# Architecture

Brownout is a pnpm monorepo with two packages and two apps. The simulation engine is a pure
TypeScript library that runs unchanged in the browser (a Web Worker) and on the server
(worker threads). Engine semantics are in [ENGINE.md](ENGINE.md); the reasons behind most
choices here are in [DECISIONS.md](DECISIONS.md).

## Packages

```mermaid
flowchart TB
  shared["@brownout/shared<br/>schemas, validation, defaults,<br/>presets, pricing, challenge rules,<br/>worker protocol, frame layout"]
  engine["@brownout/engine<br/>discrete-event simulation"]
  web["@brownout/web<br/>React editor + Web Worker"]
  api["@brownout/api<br/>Express API + worker threads"]
  engine --> shared
  web --> engine
  web --> shared
  api --> engine
  api --> shared
```

| Package            | Depends on                                     | Notes                                                                                                                                                                      |
| ------------------ | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@brownout/shared` | zod, nanoid                                    | Everything both sides must agree on: the design and scenario schemas, `validateDesign`, defaults, the five demos, prices, challenge rules and the browser worker protocol. |
| `@brownout/engine` | `shared` only                                  | No DOM, Node, clock or `Math.random`; ESLint rules enforce it. Exposes `createSimulation`, `advanceTo`, `inject`, `runToCompletion`.                                       |
| `@brownout/web`    | React, React Flow, uPlot, zustand, React Query | The editor, the live run, pages. The web app may not import the API and vice versa (lint).                                                                                 |
| `@brownout/api`    | Express 5, Drizzle, postgres.js, pg-boss       | Auth, designs, share snapshots, challenges and their verification.                                                                                                         |

## Runtime overview

```mermaid
flowchart LR
  subgraph Browser
    UI["React app"]
    W["sim.worker<br/>(engine)"]
    UI <--> W
  end
  subgraph API["API process"]
    R["Express routes"]
    B["pg-boss worker"]
    P["SimPool<br/>(worker threads, engine)"]
    E["SubmissionEvents<br/>(one LISTEN connection)"]
    B --> P
  end
  DB[("PostgreSQL")]
  UI -- "REST + cookies, /api" --> R
  E -- "SSE" --> UI
  R <--> DB
  B <--> DB
  E <--> DB
```

In development Vite serves the web app on port 5173 and proxies `/api` to the API on 3001, so
the browser sees a single origin. In production the API serves the built web app itself
(`http/web.ts`): files from `apps/web/dist` (fingerprinted assets cached for a year, gzip),
and `index.html` for every other `GET` outside `/api`, so client-side routes load directly.
The production entry point (`start.ts`) applies migrations and upserts the challenges before
the server starts; [DEPLOY.md](DEPLOY.md) covers the container.

## The live simulation in the browser

The editor never runs the engine on the main thread. `SimController` owns a Web Worker
(`apps/web/src/sim/sim.worker.ts`) and speaks the protocol defined in
`@brownout/shared/protocol`:

```mermaid
sequenceDiagram
  participant UI as Editor (React)
  participant C as SimController
  participant W as sim.worker (engine)
  UI->>C: play(design, scenario, seed)
  C->>W: init, then play(speed)
  W-->>C: ready (frame layout)
  loop slices of a few milliseconds
    W->>W: advanceTo(sim time due by now, small wall-clock budget)
    W-->>C: every 16 ms: frames (Float64Array, transferred), traces, log, status
  end
  UI->>C: crash replicas of "api"
  C->>W: inject(fault)
  W-->>C: faultApplied(fault, atMs)
  W-->>C: done(summary)
```

- **The worker paces itself.** It schedules its next slice with a message to itself (not
  `setTimeout(0)`, which browsers clamp), advances the simulation to the wall time that
  passed times the speed, and stops each slice on a small wall-clock budget. Results are
  batched into one post every 16 ms. If it misses its target several slices in a row, it
  reports itself as lagging and the run clock shows it.
- **Frames go into a non-reactive store.** Each frame is a fixed-layout row of numbers
  (global counters, then per node, then per edge; see `shared/frames.ts`). Frame buffers are
  transferred, not copied, into the `FrameStore`, which the charts read with their own timer.
- **React renders at a throttled rate.** `runStore` (zustand) receives the clock, the latest
  per-node numbers, replica states and log entries at most every 125 ms. Components subscribe
  to narrow selectors, so a run at 10× re-renders the app about 12 times a second.
- **The request animation bypasses React.** The overlay is a canvas over the React Flow pane
  with its own `requestAnimationFrame` loop. It reads trace hops (a sample of requests,
  adapted to keep about 150 new requests a second) and the node positions, and draws up to
  3,000 dots in a handful of path fills.
- **Edits reset the run.** The editor store holds the shared `Design` and `Scenario` as the
  single source of truth; React Flow nodes and edges are derived from it. Every change that
  affects results bumps `simRevision`, which stops and resets the run. Moves and renames do
  not. Validation runs debounced on every change and marks offending nodes.

### Sharing a run

A share link stores a snapshot: the design, the scenario and the seed. Faults injected
during the run are added to the scenario as scheduled faults at the simulated time the
worker reported for them (`faultApplied`), so replaying the snapshot reproduces the run
exactly. The end-to-end tests compare the results card of the original and the replay.

## The API

`apps/api/src/app.ts` builds the Express app from injected dependencies (database, job
queue, event hub, rate limits), which lets tests build it without the real infrastructure.

Request handling, in order:

1. `helmet` (security headers, a strict Content Security Policy) and `pino-http` logging.
2. `originCheck`: every mutation must come from `APP_ORIGIN` with a JSON content type, so
   cross-site forms cannot reach it. It runs before the body parser.
3. `express.json` (300 kB limit) and rate limits (a general limit, a stricter one for auth;
   submissions per user per hour are counted in the database).
4. `loadUser`: reads the session cookie and attaches the user.
5. Routes, then a central error handler that turns validation errors into `400` responses.

| Routes                                                                                                                                | Purpose                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `GET /api/auth/github`, `GET /api/auth/github/callback`, `POST /api/auth/logout`                                                      | GitHub OAuth login and logout. `POST /api/auth/dev-login` exists only in development. |
| `GET /api/me`                                                                                                                         | The current user.                                                                     |
| `GET, POST /api/designs`, `GET, PUT, DELETE /api/designs/:id`                                                                         | Saved designs. Updates are optimistic (`version`), so a stale save gets `409`.        |
| `POST /api/snapshots`, `GET /api/snapshots/:slug`, `POST /api/snapshots/:slug/fork`                                                   | Share links and forking.                                                              |
| `GET /api/challenges`, `GET /api/challenges/:slug`, `POST /api/challenges/:slug/submissions`, `GET /api/challenges/:slug/leaderboard` | Challenges.                                                                           |
| `GET /api/submissions/:id`, `GET /api/submissions/:id/events`                                                                         | A submission, and its live status as server-sent events.                              |
| `GET /api/health`                                                                                                                     | Liveness, including a database ping.                                                  |

Sessions are random 32-byte tokens stored as SHA-256 hashes, valid for 30 days and extended
while in use. Resources owned by someone else answer `404`, so their existence is not
revealed. Every response goes through an explicit DTO mapper; rows are never sent as-is.

### Data model

```mermaid
erDiagram
  users ||--o{ sessions : "logs in with"
  users ||--o{ designs : owns
  users ||--o{ design_snapshots : shares
  designs |o--o{ design_snapshots : "snapshot of"
  users ||--o{ submissions : submits
  challenges ||--o{ submissions : "receives"
  design_snapshots ||--|| submissions : "submitted design"

  users { uuid id bigint github_id text username }
  designs { uuid id uuid owner_id jsonb graph jsonb scenario int version }
  design_snapshots { uuid id text slug jsonb graph jsonb scenario text seed }
  challenges { uuid id text slug jsonb scenario jsonb rules jsonb starter_graph jsonb reference_graph }
  submissions { uuid id text status bool passed numeric cost_per_hour jsonb results }
```

Migrations are SQL files generated by Drizzle Kit (`apps/api/drizzle`) and applied by
`pnpm db:migrate`. Challenges are defined in TypeScript and upserted by `pnpm db:seed`.
pg-boss keeps its job tables in its own schema in the same database.

## Challenge verification

```mermaid
sequenceDiagram
  participant B as Browser
  participant R as API route
  participant Q as pg-boss
  participant J as verify job
  participant P as SimPool
  participant DB as PostgreSQL
  B->>R: POST /api/challenges/:slug/submissions
  R->>R: validate design + challenge rules, hourly limit
  R->>DB: insert snapshot + submission (queued)
  R->>Q: enqueue verify-submission
  R-->>B: 202 { submissionId }
  B->>R: GET /api/submissions/:id/events (SSE)
  Q->>J: job
  J->>DB: status running, NOTIFY
  par five hidden seeds
    J->>P: run(design, scenario, seed i)
  end
  P-->>J: run summaries
  J->>DB: results, verdict, cost, NOTIFY
  DB-->>R: LISTEN submission_updates
  R-->>B: event: submission (final), stream closes
```

1. `POST /api/challenges/:slug/submissions` validates the design (`validateDesign` plus
   `validateChallengeDesign`: allowed components, locked physics, the locked client node and
   edge, no dead ends), applies a per-user hourly limit, stores the design as a snapshot
   (practice seed) and a `queued` submission, and enqueues a pg-boss job.
2. The job (`jobs/verifySubmission.ts`) marks the submission `running`, runs the design on
   the challenge's five hidden seeds through the `SimPool` (fixed-size worker threads, a
   wall-clock limit per run, workers replaced after a timeout or crash), judges each run
   with `evaluateChallengeRun`, and stores masked per-seed results, the verdict and the
   worst seed's cost. The first failed run cancels the others. Server runs skip frames and
   traces and only compute the summary.
3. Every status change is announced with `NOTIFY submission_updates`; each API process
   holds one `LISTEN` connection and fans updates out to its server-sent event streams.
   A stream sends the current state first, skips unchanged payloads, sends a heartbeat every
   15 s and closes on a final status.
4. The leaderboard ranks each user's cheapest passing submission.

Hidden seeds are derived from `CHALLENGE_SEED_SECRET` with HMAC-SHA256, so the public
repository never contains them, and reference designs never leave the server.

## Testing

| Layer                   | Tool                  | What it covers                                                                                                    |
| ----------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Engine                  | Vitest, fast-check    | Queueing theory, determinism, chunking invariance, conservation, every component, every demo's outcome on 5 seeds |
| Shared, web unit        | Vitest (jsdom)        | Schemas and validation, editor store and undo, frame store, autosave, app shell                                   |
| API unit (`pnpm check`) | Vitest                | Worker pool, challenge catalogue and solvability (reference passes, starter fails)                                |
| API integration         | Vitest + PostgreSQL   | Auth, designs, snapshots, challenge pipeline, SSE, leaderboard, rate limits, no leak of hidden data               |
| End to end              | Playwright (Chromium) | Landing, presets, chaos, save, share and exact replay, challenge submission; any console error fails a test       |
