import { createApp } from './app';
import { createDatabase } from './db/client';
import { loadEnv, requireDatabaseUrl } from './env';
import { createLogger } from './http/middleware';

const env = loadEnv();
const log = createLogger(env);
const database = createDatabase(requireDatabaseUrl(env));
const app = createApp(env, { database, log });

const server = app.listen(env.API_PORT, () => {
  log.info(`[api] listening on http://localhost:${env.API_PORT} (${env.NODE_ENV})`);
});

function shutdown(signal: string): void {
  log.info(`[api] ${signal} received, shutting down`);
  server.close(() => {
    void database.close().then(() => process.exit(0));
  });
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
