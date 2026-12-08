// Production entry point (`pnpm start`, the Docker image): applies pending migrations,
// upserts the built-in challenges, then starts the server. Both steps are idempotent.
import { seedChallenges } from './challenges/seed';
import { createDatabase } from './db/client';
import { runMigrations } from './db/migrate';
import { challengeSeedSecret, loadEnv, requireDatabaseUrl } from './env';

const env = loadEnv();
const url = requireDatabaseUrl(env);
await runMigrations(url);
const database = createDatabase(url, { max: 1 });
try {
  const n = await seedChallenges(database.db, challengeSeedSecret(env));
  console.log(`[start] migrations applied, ${n} challenges up to date`);
} finally {
  await database.close();
}
await import('./index');
