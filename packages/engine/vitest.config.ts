import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // Theory and scenario tests run full simulations.
    testTimeout: 120_000,
  },
});
