// `pnpm db:seed`: upserts the built-in challenges into DATABASE_URL.
import { seedChallenges } from '../src/challenges/seed';
import { createDatabase } from '../src/db/client';
import { challengeSeedSecret, loadEnv, requireDatabaseUrl } from '../src/env';

const env = loadEnv();
const database = createDatabase(requireDatabaseUrl(env), { max: 1 });
try {
  const n = await seedChallenges(database.db, challengeSeedSecret(env));
  console.log(`[db] seeded ${n} challenges`);
} finally {
  await database.close();
}
