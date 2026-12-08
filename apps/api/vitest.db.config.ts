import { defineConfig } from 'vitest/config';

/** Integration tests against the `brownout_test` database. Not part of `pnpm check`. */
export default defineConfig({
  test: {
    include: ['test/db/**/*.test.ts'],
    globalSetup: ['test/db/globalSetup.ts'],
    // Files share one database and truncate it: run them one at a time.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
