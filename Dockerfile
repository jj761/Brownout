# syntax=docker/dockerfile:1
# Production image: one Node process that serves the API and the built web app on one
# origin. On start it applies migrations and upserts the challenges, then listens on PORT
# (or API_PORT, default 3001).

FROM node:24-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable
WORKDIR /repo

# Dependencies first, so a code change does not refetch them.
FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm fetch --frozen-lockfile
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --offline
RUN pnpm build
# The API with its production dependencies only. Workspace packages are bundled into
# dist by tsup, so only npm packages are needed at runtime.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm --filter @brownout/api deploy --prod --legacy /out

FROM node:24-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app/apps/api
COPY --from=build /out ./
COPY --from=build /repo/apps/web/dist /app/apps/web/dist
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT ?? process.env.API_PORT ?? 3001}/api/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/start.js"]
