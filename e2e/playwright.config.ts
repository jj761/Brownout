import { defineConfig, devices } from '@playwright/test';

const PORT = 5173;
const BASE_URL = process.env.BASE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: '.',
  outputDir: '../test-results',
  reporter: [['list'], ['html', { outputFolder: '../playwright-report', open: 'never' }]],
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  // The sim worker and the overlay compete for the CPU: one browser at a time.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: BASE_URL,
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
  // Against a remote BASE_URL nothing is started locally. Locally the API needs Postgres
  // (`pnpm db:up`); migrations and the challenge seed run before it starts.
  webServer: process.env.BASE_URL
    ? undefined
    : [
        {
          command: 'pnpm db:migrate && pnpm db:seed && pnpm --filter @brownout/api dev',
          cwd: '..',
          url: 'http://localhost:3001/api/health',
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
        {
          command: 'pnpm --filter @brownout/web dev',
          cwd: '..',
          port: PORT,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
      ],
});
