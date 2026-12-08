# Architecture

_To be completed in M7._ Overview: a pnpm monorepo with four packages.

- `@brownout/shared`: zod schemas, defaults, validation, frame layout, presets. No runtime deps except zod and nanoid.
- `@brownout/engine`: the pure, deterministic discrete-event simulation engine. Depends only on `shared`.
- `@brownout/web`: React editor. Runs the engine in a Web Worker.
- `@brownout/api`: Express + Postgres. Runs the engine in `worker_threads` to verify challenge submissions.

## Challenge verification

1. `POST /api/challenges/:slug/submissions` validates the design (`validateDesign` plus `validateChallengeDesign`: allowed components, locked physics, the locked client node and edge, no dead ends), applies a per-user hourly limit, stores the design as a snapshot (practice seed) and a `queued` submission, and enqueues a pg-boss job.
2. The job (`jobs/verifySubmission.ts`) marks the submission `running`, runs the design on the challenge's five hidden seeds through the `SimPool` (fixed-size `worker_threads`, a wall-clock limit per run, workers replaced after a timeout or crash), judges each run with `evaluateChallengeRun`, and stores masked per-seed results, the verdict and the worst seed's cost. The first failed run cancels the others.
3. Every status change is announced with `NOTIFY submission_updates`; each API process holds one `LISTEN` connection and fans updates out to its server-sent event streams (`GET /api/submissions/:id/events`).
4. The leaderboard ranks each user's cheapest passing submission.

Hidden seeds are derived from `CHALLENGE_SEED_SECRET` with HMAC-SHA256, so the public repository never contains them, and reference designs never leave the server.
