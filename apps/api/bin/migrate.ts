// `pnpm db:migrate`: applies pending migrations to DATABASE_URL.
import { runMigrations } from '../src/db/migrate';
import { loadEnv, requireDatabaseUrl } from '../src/env';

const url = requireDatabaseUrl(loadEnv());
await runMigrations(url);
console.log(`[db] migrations applied to ${new URL(url).pathname.slice(1)}`);
