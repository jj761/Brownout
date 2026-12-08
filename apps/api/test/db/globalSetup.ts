import { runMigrations } from '../../src/db/migrate';
import { testDatabaseUrl } from './support';

/** Brings the test database up to the latest migration once per run. */
export default async function setup(): Promise<void> {
  await runMigrations(testDatabaseUrl());
}
