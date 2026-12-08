import { defineConfig } from 'vitest/config';

/** Unit tests: never touch Postgres. Part of `pnpm check`. */
export default defineConfig({
  test: {
    include: ['test/unit/**/*.test.ts'],
  },
});
