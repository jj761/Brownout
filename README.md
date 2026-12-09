# Brownout

**Watch your architecture fail before production does.** Brownout is a system-design
simulator that runs in the browser: draw an architecture, send traffic through it, break
things on purpose, and watch latency, throughput, queues, replica health and cost react live.

![The Brownout landing page: "Backend system design simulator", with the real editor running the Retry Storm demo in the hero](docs/media/landing.png)

[![Watch the 2½-minute walkthrough of every feature](docs/media/walkthrough-poster.png)](docs/media/walkthrough.mp4)

_The full walkthrough (MP4, 2:33, no sound, captioned): the landing page, a demo failing and its
fix, live chaos, editing, saving and sharing, a challenge verified on the server, the
leaderboard, saved designs, keyboard shortcuts and the dark theme.
[Chapters](#walkthrough) are listed below._

![Retry Storm: a 10-second database slowdown that the system never recovers from, then the fixed design riding it out](docs/media/retry-storm.gif)

_The Retry Storm demo at 10×: a 10-second database slowdown triggers immediate client
retries that keep the system overloaded long after the database recovers. The fixed design
(backoff with jitter, deadline propagation, a circuit breaker) recovers within seconds._

**Try it:** run it locally in a few minutes ([Getting started](#getting-started)), or deploy
your own copy with [docs/DEPLOY.md](docs/DEPLOY.md).

**Contents:** [Why](#why) · [Walkthrough](#walkthrough) · [A tour of the app](#a-tour-of-the-app) ·
[How it works](#how-it-works) · [Validation](#validation) · [Performance](#performance) ·
[Failure modes](#failure-modes-you-can-reproduce) · [Features](#features) ·
[Design](#design) · [Getting started](#getting-started) · [Usage](#usage) ·
[Testing](#testing) · [Design decisions](#design-decisions-and-trade-offs) ·
[Limitations](#limitations)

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

## Walkthrough

[The walkthrough video](docs/media/walkthrough.mp4) runs 2:33 and is captioned throughout.
Chapters:

| Time | What it shows                                                                         |
| ---- | ------------------------------------------------------------------------------------- |
| 0:00 | The landing page: the live demo in the hero, _Before_ and _After the fix_             |
| 0:28 | The sandbox: picking a demo and reading its explanation                               |
| 0:33 | Retry Storm at 10×: the database slows down and failures cascade up the graph         |
| 0:44 | Inspecting a component, the event log, and the results of a finished run              |
| 1:02 | The fixed variant, with every API replica crashed and recovered while it runs         |
| 1:16 | Adding a component from the palette, validation, undo                                 |
| 1:22 | Logging in, saving to My designs, and sharing a link that replays the run             |
| 1:40 | A challenge: the brief, a practice run, submitting, and the server's verdict per seed |
| 2:04 | The leaderboard and a passing submission                                              |
| 2:12 | My designs, the keyboard shortcuts, and the dark theme                                |

The video, the GIFs and the screenshots below are recorded from the running app by
`pnpm demo:media` and `pnpm demo:gif` ([scripts/](scripts/)), so they can be regenerated after a
change to the interface.

## A tour of the app

### The landing page

The landing page runs the real editor in its hero: the Retry Storm demo plays live at 2×, and
_After the fix_ switches it to the repaired design on the same traffic. Below it, one screen each
explains the queueing model, the chaos menu, and the five challenges.

![The landing page's challenge section: five challenges with their level and what happens in each](docs/media/landing-challenges.png)

### The sandbox and its demos

`/play` opens the editor. The left sidebar lists the five demos and the component palette; the
right side is the inspector; the bottom panel holds the charts, the event log and the results.
Each demo comes with an explanation of what to watch and how to fix it, and a link to load the
fixed variant.

![The editor 40 simulated seconds into Retry Storm, with the demo's explanation in the sidebar: the users, load balancer and API fail while the database is healthy again](docs/media/editor-retry-storm.png)

Above: Retry Storm at 40 s. The database (right) has recovered, but the API is saturated by
retries: its queue is full (5.0k of 5.0k), p99 is 1.38 s, and the failures run back up to the
users. Every component is drawn as a card:

<img src="docs/media/node-card.png" alt="The API's card: name and type, a fail status, two replica glyphs, calls, p99, a full utilization bar and a full queue bar" width="240">

- **Header:** the name, the component type, and a status glyph: a check for healthy, a
  triangle for degraded, an octagon for failing. Status never relies on colour alone.
- **Replica glyphs:** one per replica, each state with its own shape: a filled square is up, a
  hollow centre busy, a half-filled square slow, pause bars hung, a cross down, a dashed outline
  provisioning, an arrow draining.
- **Readouts:** calls per second, p99 latency, failures per second, and utilization and queue
  bars, which turn hatched when they fill.
- **Edges** are drawn thicker with more traffic and coloured by the health of the calls on them.

### Inspector, event log and results

Selecting a component opens it in the inspector (right), with every parameter, its unit and a
short explanation; it also estimates the component's capacity from the current settings. When a
run finishes, the Results tab shows the SLO outcome, latency percentiles, goodput, retries and
the cost per hour, with a table per component below, and the timeline scrubs back through the
run.

![The finished Retry Storm run: the API selected in the inspector, and the results tab with a 19.63% success ratio, 79.99% error rate, p99 889 ms and $0.51/h](docs/media/results.png)

### Chaos while it runs

Every component has a chaos menu (its ⚡ button, or right-click): crash one replica or all of
them, hang or slow a replica, inject a 20% error rate, then recover. Connections can be
partitioned, and _Zones_ takes a whole availability zone down. Faults injected live are recorded
with the run, so a shared link replays them exactly.

![Crashing every API replica of the fixed Retry Storm design while it runs, then recovering them](docs/media/chaos.gif)

![The charts after the crash: throughput turns to unavailable while the replicas are down, and latency and throughput return after the recovery](docs/media/charts-chaos.png)

### Saving and sharing

Logging in (GitHub, or a username-only login in development) lets you save designs to your
account. _Share_ creates a link that replays the exact run, with the same design, scenario,
seed and faults. Anyone with the link sees it read-only and can fork it into their own designs.

<img src="docs/media/share-dialog.png" alt="The share dialog: anyone with the link sees this design read-only and can replay the exact run" width="520">

![A shared snapshot of the fixed Retry Storm design: read-only, shared by demo, with its seed and a Fork button](docs/media/shared-snapshot.png)

### Challenges

Five challenges fix the traffic, the faults and the hardware prices, and set the goals. Only the
components a challenge allows appear in its palette. A practice run in the browser is judged
exactly like a submission; _Submit_ sends the design to the server, which runs it on five hidden
seeds and streams the verdict back seed by seed.

![The challenges list: five challenges with their level, status and leaderboard](docs/media/challenges.png)

![First Contact: the brief and goals on the left, only the allowed components in the palette, and a practice verdict that missed the p99 and error-rate goals](docs/media/challenge-practice.png)

![The First Contact challenge in motion: the starter design's practice run misses its goals, then the submission fails on all five hidden seeds](docs/media/challenge.gif)

The submission page shows each hidden seed with its latency, error rate and cost against the
goals, so a failing design says what to fix:

![A failed submission: each hidden seed's p99 latency, error rate and cost against the goals](docs/media/submission-failed.png)

![A passing submission: every goal met on every hidden seed](docs/media/submission-passed.png)

Designs that pass are ranked by cost on each challenge's leaderboard. (The screenshot is from
a local database, where the players are test accounts.)

![The First Contact leaderboard: rank, player, cost per hour and when it was verified](docs/media/leaderboard.png)

### My designs, the keyboard, and the dark theme

![My designs: saved designs with their update time, Duplicate and Delete](docs/media/designs.png)

<img src="docs/media/shortcuts.png" alt="The keyboard shortcuts dialog" width="360">

Everything works from the keyboard; press `?` anywhere for the shortcuts. The dark theme keeps
the same status colours and glyphs:

![The Thundering Herd demo in the dark theme, after the cache restart sends the read load to the database](docs/media/editor-dark.png)

### On a phone

The landing page and shared links work on phones; editing needs a screen at least 1024 px wide.

<table>
  <tr>
    <td width="50%" align="center"><img src="docs/media/phone-landing.png" alt="The landing page on a phone" width="300"></td>
    <td width="50%" align="center"><img src="docs/media/phone-shared.png" alt="A shared snapshot on a phone, read-only" width="300"></td>
  </tr>
</table>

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
animation draws on its own canvas), and the landing page scores 93 for performance (the median
of three runs) and 100 for accessibility and best practices in Lighthouse (desktop, production
build).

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
  inspector that work from the keyboard. Status is shown by shape as well as colour.
- **Phones:** the landing page and shared links work on small screens.

## Design

The interface follows one design system for the landing page and the tool, described in
[DESIGN.md](DESIGN.md): Reddit Sans with JetBrains Mono for seeds and ids, a cool grey ground
with one cobalt accent, sharp corners and hairline borders, a light default theme and a dark
one. Text is never smaller than 13 px and numbers are tabular. Ok, warn and fail each have their
own colour and glyph, and failing bars are hatched, so no state depends on telling colours apart.
Motion is used only where it carries information, and it stops under reduced motion.

[docs/design/](docs/design/) holds the audit of the previous interface with its screenshots
(`before/`), the comp, and the same views after the redesign (`after/`).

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
pnpm demo:media                                 # re-record the walkthrough and screenshots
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
scripts/      Recorders for the demo GIF, the walkthrough video and the screenshots
docs/         Architecture, engine semantics, validation report, decisions, demo script,
              design audit and screenshots (design/), README media (media/)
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
- Editing needs a screen at least 1024 px wide; on smaller screens the landing page and shared
  links work, and the editing pages say so.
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
