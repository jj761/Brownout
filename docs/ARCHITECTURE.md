# Architecture

_To be completed in M7._ Overview: a pnpm monorepo with four packages.

- `@brownout/shared`: zod schemas, defaults, validation, frame layout, presets. No runtime deps except zod and nanoid.
- `@brownout/engine`: the pure, deterministic discrete-event simulation engine. Depends only on `shared`.
- `@brownout/web`: React editor. Runs the engine in a Web Worker.
- `@brownout/api`: Express + Postgres. Runs the engine in `worker_threads` to verify challenge submissions.
