# Brownout

**Watch your architecture fail before production does.** Brownout is a system-design
simulator that runs in the browser: draw an architecture, send traffic through it, break
things on purpose, and watch latency, throughput, queues, replica health and cost react live.

![Retry Storm: a 10-second database slowdown that the system never recovers from, then the fixed design riding it out](docs/media/retry-storm.gif)

_The Retry Storm demo at 10×: a 10-second database slowdown triggers immediate client
retries that keep the system overloaded long after the database recovers. The fixed design
(backoff with jitter, deadline propagation, a circuit breaker) recovers within seconds._

**Try it:** run it locally in a few minutes ([Getting started](#getting-started)), or deploy
your own copy with [docs/DEPLOY.md](docs/DEPLOY.md).

## Why

Most of what goes wrong in distributed systems is about dynamics, not boxes and arrows:
queues that fill once utilization passes 85%, retries that triple the load on a struggling
dependency, a slow replica that keeps passing health checks, a cache restart that sends every
read to the database. Diagrams cannot show any of that, and learning it in production is
expensive.

Brownout lets you build the diagram and then run it. Every component is a queue with
workers, every request is simulated individually, and the numbers come from a simulation
engine that is checked against queueing theory, so what you see is what that design does
under that load.

## How it works

Brownout is a **discrete-event simulation**. Each component (service, database, cache, load
balancer and so on) is a queueing station: replicas with a number of workers and a bounded
queue, a service-time distribution, and rules for calling the next component. Clients create
requests from a traffic shape (constant, ramp, spike, steps, diurnal); each request becomes a
tree of calls that travel along edges with latency, timeouts, retries and fan-out.

The engine keeps a priority queue of future events (an arrival, a service completing, a
response arriving, a timeout firing, a fault starting) and jumps from one to the next, so a
minute of simulated traffic at thousands of requests per second takes a fraction of a second
to compute. Every source of randomness has its own seeded stream, so a run is reproducible
from its design, scenario and seed.

The same engine runs in two places: in a Web Worker in the browser for the live editor, and in
Node.js worker threads on the server to verify challenge submissions.

```mermaid
flowchart LR
  subgraph Browser
    UI["React editor<br/>(React Flow, uPlot)"]
    W["Web Worker<br/>@brownout/engine"]
    UI -- "design, scenario, live faults" --> W
    W -- "frames, stats, traces, log" --> UI
  end
  subgraph API["API process (Express 5)"]
    R["REST routes<br/>auth, designs, snapshots, challenges"]
    J["verification job"]
    P["SimPool<br/>worker threads running @brownout/engine"]
    S["server-sent events"]
    R -- enqueue --> J
    J --> P
    J -- "NOTIFY submission_updates" --> S
  end
  DB[("PostgreSQL<br/>data + pg-boss queue")]
  UI -- "/api" --> R
  S -- "live verdict" --> UI
  R --- DB
  J --- DB
```

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (system) and
[docs/ENGINE.md](docs/ENGINE.md) (simulation semantics).

## Validation

The engine is tested against closed-form queueing results on five seeds per case. A summary
of the generated report, [docs/VALIDATION.md](docs/VALIDATION.md) (`pnpm validate`):

| Case                                | Quantity                 | Theory | Simulated | Error |
| ----------------------------------- | ------------------------ | -----: | --------: | ----: |
| M/M/1, ρ = 0.5                      | Mean time in system (ms) |  2.000 |     2.001 | 0.04% |
| M/M/1, ρ = 0.8                      | Mean time in system (ms) |  5.000 |     4.970 | 0.60% |
| M/M/c, c = 4, ρ = 0.8               | Probability of waiting   | 0.5964 |    0.5957 | 0.12% |
| M/M/c, c = 4, ρ = 0.8               | Mean time in system (ms) |  1.746 |     1.746 | 0.00% |
| M/M/1/K, K = 5, ρ = 0.9             | Blocking probability     | 0.1260 |    0.1255 | 0.45% |
| M/D/1, ρ = 0.7                      | Mean time in system (ms) |  2.167 |     2.164 | 0.11% |
| Full reference design at 38,000 rps | Little's Law, worst node |      – |         – | 0.90% |

Every check is within its tolerance (±2–5% by case). The tests also check determinism,
chunking invariance (a run's output is byte-identical however it is split into steps),
conservation of requests, and that a fault injected live replays identically.

## Performance

`pnpm bench` runs the reference design (client → load balancer → service → cache →
database) at 30,000 rps for 20 s of simulated time:

| Measure                                   | Value                               |
| ----------------------------------------- | ----------------------------------- |
| Events per run                            | 6.68M (about 11 per request)        |
| Throughput, median, pinned to the P-cores | 2.80M events/s                      |
| Throughput, first cool run                | 3.50M events/s                      |
| Wall time per run                         | 2.39 s (8.4× faster than real time) |
| Peak memory                               | 115 MB                              |

Measured on an Intel Core i7-1255U laptop (15 W, 2 performance and 8 efficiency cores) with
Node.js 24.14; results vary by about ±40% with thermal state. The hot path allocates
nothing: calls, events and queues live in typed arrays. See
[ENGINE.md, Performance](docs/ENGINE.md#10-performance).

In the browser, the editor re-renders about 12 times a second during a run at 10× (the request
animation draws on its own canvas), and the landing page scores 93–94 for performance and 100
for accessibility in Lighthouse (desktop).

## Failure modes you can reproduce

Each demo in `/play` comes with an explanation and a fixed variant:

| Demo                    | What breaks                                                                                                | The fix                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| **The Hockey Stick**    | Traffic ramps toward capacity; p99 stays flat, then climbs more than 8× once utilization passes about 85%. | A third replica keeps peak utilization near 75%.                                 |
| **Retry Storm**         | A 10 s database slowdown plus immediate retries keeps the system overloaded after the database recovers.   | Exponential backoff with jitter, deadline propagation and a circuit breaker.     |
| **Thundering Herd**     | A 2 s cache restart sends the whole read load to a small database and thousands of requests fail.          | A rate limiter in front of the database sheds the excess.                        |
| **Gray Failure**        | One replica turns 10× slower but passes health checks and keeps a quarter of the traffic.                  | `least_outstanding` balancing starves the slow replica.                          |
| **Queue to the Rescue** | A 10× write spike overloads a database that writes synchronously; over 30% of requests fail.               | A message queue absorbs the spike and drains it at a pace the database can take. |

The engine's scenario tests assert each of these outcomes on five seeds.

## Features

- **Visual editor.** Drag components onto a canvas, connect them, and configure every
  parameter: replicas, workers, service-time distributions, timeouts, retries with backoff and
  jitter, fan-out, cache size, database read replicas, autoscaling.
- **Live simulation** at 0.25×–50× or as fast as possible, with replica-state dots,
  utilization and queue bars, weighted edges, an animated request overlay, latency and
  throughput charts, an event log, and a results card with SLOs and cost.
- **Chaos.** Crash, hang or slow replicas, inject error rates, partition edges, or take a
  whole zone down while the run is going, or schedule faults in the scenario.
- **Accounts and sharing.** Log in with GitHub, save designs, and share a run as a link that
  anyone can replay with identical results, then fork it.
- **Challenges.** Five problems with fixed traffic, failures and hardware. Practise in the
  browser, then submit: the server runs your design on five hidden seeds, streams the verdict
  live, and ranks passing designs by cost on a leaderboard.
- **Light and dark themes**, keyboard shortcuts (press `?` for the list), and a palette and
  inspector that work from the keyboard.

## Tech stack

| Part              | Stack                                                                      |
| ----------------- | -------------------------------------------------------------------------- |
| `packages/shared` | TypeScript, zod schemas, design validation, presets, challenge rules       |
| `packages/engine` | Pure TypeScript discrete-event simulation (no DOM or Node APIs)            |
| `apps/web`        | React 19, Vite, Tailwind CSS 4, React Flow, uPlot, zustand, TanStack Query |
| `apps/api`        | Express 5, PostgreSQL, Drizzle ORM, pg-boss, pino                          |
| Tooling           | pnpm workspaces, Vitest, fast-check, Playwright, ESLint, Prettier          |

## Getting started

### Prerequisites

- [Node.js 24](https://nodejs.org/) (see `.nvmrc`)
- pnpm 10 through Corepack: run `corepack enable` once. On Windows, run it from a terminal
  opened as administrator if Node.js is installed under `Program Files`.
- [Docker](https://www.docker.com/) for PostgreSQL (accounts, saving, sharing, challenges)

### Install and run

The same commands work in PowerShell and in a Linux or macOS shell:

```sh
git clone https://github.com/jj761/Brownout.git
cd Brownout
pnpm install
cp .env.example .env    # the defaults work for local development
pnpm db:up              # PostgreSQL in Docker on localhost:5434
pnpm db:migrate
pnpm db:seed            # the built-in challenges
pnpm dev                # web on http://localhost:5173, API on http://localhost:3001
```

Open <http://localhost:5173>. With `DEV_LOGIN=true` (the default in `.env.example`) the login
dialog offers a username-only development login, so no GitHub app is needed. To use GitHub
login, create an OAuth app with the callback URL
`http://localhost:5173/api/auth/github/callback` and set `GITHUB_CLIENT_ID` and
`GITHUB_CLIENT_SECRET` in `.env`.

**Only the editor, without Docker:** after `pnpm install`, run
`pnpm --filter @brownout/web dev`. The sandbox at `/play` and the landing demo run entirely
in the browser; saving, sharing and challenges need the API and database.

### Build

```sh
pnpm build    # apps/web/dist and apps/api/dist
pnpm start    # migrates, seeds the challenges, then serves the API and the web app
```

`pnpm start` serves everything on one port (`API_PORT`, default 3001). For a production
container, `docker build -t brownout .` builds the same thing as an image; deployment, the
production settings and a GitHub OAuth app for it are described in
[docs/DEPLOY.md](docs/DEPLOY.md).

## Usage

### In the browser

1. The landing page runs the Retry Storm demo live; switch between _Before_ and _After the
   fix_.
2. Open `/play`, pick a demo from the sidebar, press Play (or Space) and set the speed to 10×.
3. Open a component's ⚡ menu (or right-click it) and crash its replicas; watch the charts and
   the event log.
4. Load the fixed variant to see the same traffic handled well.
5. Log in, press Save to keep the design, and Share for a link that replays the run exactly.
6. Open `/challenges`, pick one, and improve the starter design. Press Play for a practice
   verdict, then Submit to have the server verify it and rank it on the leaderboard.

### From the command line

The engine also runs headless:

```sh
pnpm sim --preset retry-storm --seed abc        # run a demo and print a summary
pnpm sim --preset retry-storm --fixed --json    # the fixed variant, as JSON
pnpm sim --design design.json --scenario scenario.json --seed abc
pnpm validate                                   # regenerate docs/VALIDATION.md
pnpm bench                                      # engine benchmark
pnpm demo:gif                                   # re-record the GIF (needs pnpm dev and ffmpeg)
```

Demo ids: `hockey-stick`, `retry-storm`, `thundering-herd`, `gray-failure`, `queue-rescue`.

## Testing

```sh
pnpm check      # typecheck, lint and unit tests (no database needed)
pnpm test:db    # API integration tests against PostgreSQL (brownout_test)
pnpm e2e        # Playwright end-to-end tests; starts the API and web dev servers
```

The engine tests cover queueing theory, determinism and chunking invariance (property
tests), conservation, and every demo's outcome on five seeds. The API unit tests prove each
challenge solvable: its reference design passes every hidden seed with budget to spare, and
its starter design fails. Every end-to-end test fails on a console error or an uncaught
exception in the page. CI runs all of it on Linux with PostgreSQL as a service, except the
`@perf` overlay test, whose timing depends on the machine.

## Project structure

```text
apps/
  api/        Express API: auth, designs, snapshots, challenges, verification jobs
  web/        React editor, simulation worker, pages
packages/
  engine/     Discrete-event simulation engine, CLI, validation and benchmark
  shared/     Schemas, defaults, validation, frame layout, presets, pricing, challenge rules
e2e/          Playwright tests
scripts/      Demo GIF recorder
docs/         Architecture, engine semantics, validation report, decisions, demo script
```

## Design decisions and trade-offs

The full log with reasons is in [docs/DECISIONS.md](docs/DECISIONS.md). The main ones:

- **One pure engine for browser and server.** `@brownout/engine` uses no DOM or Node APIs,
  no clock and no `Math.random`, and lint rules enforce it. The browser runs it in a Web
  Worker for the live view; the server runs the same code in worker threads to verify
  submissions, so a design behaves the same when it is judged as when it was practised.
- **Determinism and common random numbers.** Each source of randomness (arrivals, the
  read/write mix, keys, service times per component, retry jitter per connection) has its
  own seeded stream. A run is reproducible from its design, scenario and seed, which is all a
  share link stores. Changing one component does not reshuffle the randomness of the others,
  so comparing two designs on the same seed compares the designs, not the luck.
- **Live faults replay exactly.** A fault injected during a run is recorded at the simulated
  time it took effect and replays as a scheduled fault with identical results.
- **Server-sent events over WebSockets.** Submission updates flow one way, from server to
  browser. SSE is plain HTTP through the same origin, reconnects on its own, and needs no
  extra protocol on either side.
- **pg-boss over Redis.** Verification jobs are stored in PostgreSQL, which the app needs
  anyway: one fewer service to run and back up. Status changes fan out to each API process
  with Postgres `LISTEN`/`NOTIFY`.
- **Single-origin deployment.** In production the API serves the web build from the same
  process and port, so cookies, the Origin check on mutations and the OAuth callback need no
  CORS setup, and one container is the whole app.
- **Hidden challenge seeds** are derived from a server secret with HMAC, so the public
  repository never contains them, and reference designs never leave the server.

## Limitations

- The model is abstract: connections have a latency distribution rather than a network
  topology, the cache is a single LRU, and database contention is a simple utilization curve.
  It shows the shape of failures, not exact production numbers.
- A design is limited to 60 components and 200 connections, a run to 600 s of simulated
  time, and traffic to 100,000 requests per second.
- Live speed depends on one CPU core in the browser; very busy designs fall behind the chosen
  speed, and the run clock says so ("lagging").
- The editor needs a screen at least 1024 px wide.
- GitHub is the only login provider, and challenge verification runs inside the API process:
  fine for one server, not for a large fleet.

## Roadmap

- More challenges, and comparing two runs side by side.
- Importing and exporting designs as JSON files.
- More components, such as a CDN and multi-region databases.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): system architecture and request flows
- [docs/DEPLOY.md](docs/DEPLOY.md): the production image, Fly.io and Neon, configuration
- [docs/ENGINE.md](docs/ENGINE.md): engine semantics as implemented
- [docs/VALIDATION.md](docs/VALIDATION.md): engine results against queueing theory
- [docs/DECISIONS.md](docs/DECISIONS.md): design decisions and their reasons
- [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md): a 60–90 second demo walkthrough

## License

[MIT](LICENSE)
