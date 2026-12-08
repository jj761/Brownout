# Brownout

A system-design simulator that runs in the browser. Draw an architecture (clients, load
balancers, services, caches, databases, queues, rate limiters, circuit breakers), send traffic
through it, break things on purpose, and watch how it behaves: latency percentiles,
throughput, queue depth, replica health and cost, live.

Under the hood is a deterministic discrete-event simulation engine. The same design, scenario
and seed always produce the same run, down to the last request, which is what makes share
links replay exactly. The engine is validated against closed-form queueing theory (M/M/1,
M/M/c, M/M/1/K, M/D/1, Little's Law); see [docs/VALIDATION.md](docs/VALIDATION.md).

## Features

- **Visual editor.** Drag components onto a canvas, connect them, and configure every
  parameter: replicas, workers, service-time distributions, timeouts, retries with backoff and
  jitter, fan-out, cache size, database read replicas, autoscaling.
- **Live simulation.** Runs in a Web Worker at 0.25×–50× or as fast as possible, with
  replica-state dots, utilization and queue bars, weighted edges, an animated request overlay,
  latency and throughput charts, an event log and a results card with SLOs and cost.
- **Chaos.** Crash, hang or slow replicas, inject error rates, partition edges, or take a
  whole zone down while the run is going, or schedule faults in the scenario.
- **Built-in failure modes.** Five demos, each with a fixed variant: The Hockey Stick,
  Retry Storm, Thundering Herd, Gray Failure and Queue to the Rescue.
- **Accounts and sharing.** Log in with GitHub, save designs, and share a run as a link that
  anyone can replay with identical results, then fork into their own designs.
- **Challenges.** Five problems with fixed traffic, failures and hardware. Practise in the
  browser, then submit: the server runs the design on five hidden seeds, streams the verdict
  live, and ranks passing designs by cost on a leaderboard.
- **Deterministic engine.** Seeded, named random streams; results do not depend on how the
  run is chunked, and a fault injected live replays identically as a scheduled one.
- **Light and dark themes**, keyboard shortcuts (press `?` for the list), and a palette and
  inspector that work from the keyboard.

## Tech stack

| Part              | Stack                                                                      |
| ----------------- | -------------------------------------------------------------------------- |
| `packages/shared` | TypeScript, zod schemas, design validation, presets                        |
| `packages/engine` | Pure TypeScript discrete-event simulation (no DOM or Node APIs)            |
| `apps/web`        | React 19, Vite, Tailwind CSS 4, React Flow, uPlot, zustand, TanStack Query |
| `apps/api`        | Express 5, PostgreSQL, Drizzle ORM, pino                                   |
| Tooling           | pnpm workspaces, Vitest, fast-check, Playwright, ESLint, Prettier          |

## Getting started

### Prerequisites

- Node.js 24 (see `.nvmrc`)
- pnpm 10, enabled through Corepack: `corepack enable`
- Docker, for the PostgreSQL database used by accounts and saving

### Install and run

```sh
pnpm install
cp .env.example .env    # then edit as needed
pnpm db:up              # PostgreSQL in Docker on localhost:5434
pnpm db:migrate
pnpm db:seed            # the built-in challenges
pnpm dev                # web on http://localhost:5173, API on http://localhost:3001
```

Open <http://localhost:5173/play> to use the editor. The sandbox works without an account
or database; saving, sharing and challenges need the API and PostgreSQL. Challenge
submissions are verified in the API process, on `SIM_POOL_SIZE` worker threads.

In development, `DEV_LOGIN=true` enables a username-only login so you do not need a GitHub
OAuth app. To use GitHub login, create an OAuth app with the callback URL
`http://localhost:5173/api/auth/github/callback` and set `GITHUB_CLIENT_ID` and
`GITHUB_CLIENT_SECRET` in `.env`.

### Build

```sh
pnpm build    # apps/web/dist and apps/api/dist
pnpm start    # runs the built API
```

## Usage

### In the browser

The landing page (`/`) runs the Retry Storm demo live; switch between _Before_ and _After the
fix_ to compare the two designs.

1. Open `/play` and pick a demo from the sidebar, for example **Retry Storm**.
2. Press Play (or Space) and change the speed to 10×.
3. Open a node's ⚡ menu and crash its replicas, then watch the charts and event log.
4. Load the fixed variant to see the same traffic handled well.
5. Log in, press Save to keep the design, and Share to get a link that replays the run.
6. Open `/challenges`, pick one, and improve the starter design. Press Play for a practice
   verdict, then Submit to have the server verify it and put you on the leaderboard.

### From the command line

The engine also runs headless:

```sh
# Run a built-in demo and print a summary
pnpm sim --preset retry-storm --seed abc

# The fixed variant, as JSON
pnpm sim --preset retry-storm --fixed --json

# Your own design and scenario files
pnpm sim --design design.json --scenario scenario.json --seed abc

# Regenerate the queueing-theory validation report
pnpm validate

# Engine benchmark (events per second on the reference design)
pnpm bench
```

Demo ids: `hockey-stick`, `retry-storm`, `thundering-herd`, `gray-failure`, `queue-rescue`.

## Testing

```sh
pnpm check      # typecheck, lint and unit tests (no database needed)
pnpm test:db    # API integration tests against PostgreSQL (brownout_test)
pnpm e2e        # Playwright end-to-end tests; starts the API and web dev servers
```

Every end-to-end test fails on a console error or an uncaught exception in the page.

The engine tests include queueing-theory checks, determinism and chunking-invariance
property tests, conservation checks and scenario tests for every demo on five seeds. The
API unit tests prove every challenge solvable: its reference design passes all hidden seeds
with budget to spare, and its starter design fails.

## Project structure

```text
apps/
  api/        Express API: auth, designs, snapshots, challenges, verification jobs
  web/        React editor, simulation worker, pages
packages/
  engine/     Discrete-event simulation engine, CLI, validation and benchmark
  shared/     Schemas, defaults, validation, frame layout, presets, pricing
e2e/          Playwright tests
docs/         Engine semantics, validation report, design decisions
```

## Documentation

- [docs/ENGINE.md](docs/ENGINE.md): engine semantics as implemented
- [docs/VALIDATION.md](docs/VALIDATION.md): engine results against queueing theory
- [docs/DECISIONS.md](docs/DECISIONS.md): design decisions and their reasons
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): package overview

## Status

The landing page, the editor, the engine, accounts, saving, sharing and challenges
(server-verified submissions with a leaderboard) work. Lighthouse (desktop) scores the
landing page 93–94 for performance and 100 for accessibility. A production Docker image is not
built yet; the `Dockerfile` is a placeholder.

## License

[MIT](LICENSE)
