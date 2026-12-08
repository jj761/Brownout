import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app';
import { createDatabase } from './db/client';
import { loadEnv, requireDatabaseUrl } from './env';
import { createLogger } from './http/middleware';
import { findWebDist } from './http/web';
import { startJobs } from './jobs/boss';
import { verifySubmission } from './jobs/verifySubmission';
import { SubmissionEvents } from './realtime/notify';
import { SimPool } from './sim/pool';

const env = loadEnv();
const log = createLogger(env);
const databaseUrl = requireDatabaseUrl(env);
const database = createDatabase(databaseUrl);
const pool = new SimPool({ size: env.SIM_POOL_SIZE, wallTimeoutMs: env.SIM_WALL_TIMEOUT_MS });
const events = new SubmissionEvents(database.sql);
await events.start();
const jobs = await startJobs({
  databaseUrl,
  concurrency: env.SIM_POOL_SIZE,
  verify: (id) => verifySubmission({ database, pool, log }, id),
  log,
});
const webDist = findWebDist(env.WEB_DIST, dirname(fileURLToPath(import.meta.url)));
const app = createApp(env, {
  database,
  log,
  events,
  enqueueVerification: (id) => jobs.enqueueVerification(id),
  ...(webDist !== null ? { webDist } : {}),
});

const server = app.listen(env.API_PORT, () => {
  log.info(`[api] listening on http://localhost:${env.API_PORT} (${env.NODE_ENV})`);
  if (webDist !== null) log.info(`[api] serving the web app from ${webDist}`);
});

let stopping = false;
function shutdown(signal: string): void {
  if (stopping) return;
  stopping = true;
  log.info(`[api] ${signal} received, shutting down`);
  // Open event streams would hold the server open; closing them lets close() finish.
  server.closeAllConnections();
  server.close(() => {
    void (async () => {
      await jobs.stop().catch((err: unknown) => log.error({ err }, '[jobs] stop failed'));
      await events.close();
      await pool.close();
      await database.close();
      process.exit(0);
    })();
  });
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
