// Programmatic migrator: used by `pnpm db:migrate`, the test global setup and (M8) the
// production start command. Migrations are the SQL files drizzle-kit generated into
// apps/api/drizzle, committed to the repo.
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDatabase } from './client';

/** The migrations folder, from the source tree (dev, tests) or next to the bundle (prod). */
export function migrationsFolder(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const candidate of [resolve(here, '../../drizzle'), resolve(here, '../drizzle')]) {
    if (existsSync(resolve(candidate, 'meta/_journal.json'))) return candidate;
  }
  throw new Error(`No migrations folder found near ${here}`);
}

export async function runMigrations(url: string): Promise<void> {
  const database = createDatabase(url, { max: 1 });
  try {
    await migrate(database.db, { migrationsFolder: migrationsFolder() });
  } finally {
    await database.close();
  }
}
