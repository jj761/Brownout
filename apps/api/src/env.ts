import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  APP_ORIGIN: z.url().default('http://localhost:5173'),
  /** Required to run the server; `requireDatabaseUrl` enforces it where a DB is opened. */
  DATABASE_URL: z.string().min(1).optional(),
  /** Integration tests only. Must name a database ending in `_test`. */
  TEST_DATABASE_URL: z.string().min(1).optional(),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  DEV_LOGIN: booleanString.default(false),
  SIM_POOL_SIZE: z.coerce.number().int().min(1).max(32).default(2),
  SIM_WALL_TIMEOUT_MS: z.coerce.number().int().min(1000).default(120_000),
  /**
   * Hidden challenge seeds are derived from this when challenges are seeded, so the
   * public source never reveals the seeds a deployment verifies with.
   */
  CHALLENGE_SEED_SECRET: z.string().min(16).optional(),
  /** The built web app to serve. Defaults to apps/web/dist when it exists. */
  WEB_DIST: z.string().min(1).optional(),
});

export type Env = z.infer<typeof envSchema>;

/** Loads the nearest `.env` (cwd, then up to two parents) if present. Real env vars win. */
function loadDotEnv(): void {
  for (const dir of ['.', '..', '../..']) {
    const file = resolve(process.cwd(), dir, '.env');
    if (existsSync(file)) {
      process.loadEnvFile(file);
      return;
    }
  }
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  if (source === process.env) loadDotEnv();
  // `KEY=` with nothing after it (as in .env.example) means "not set", not an empty value.
  const set = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ''));
  // Hosting platforms announce the port to listen on as PORT.
  if (set.API_PORT === undefined && set.PORT !== undefined) set.API_PORT = set.PORT;
  const parsed = envSchema.safeParse(set);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `  ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment:\n${details}`);
  }
  return parsed.data;
}

const DEV_SEED_SECRET = 'development-only-challenge-seeds';

/** The secret for hidden seeds. Production must set its own. */
export function challengeSeedSecret(env: Env): string {
  if (env.CHALLENGE_SEED_SECRET !== undefined) return env.CHALLENGE_SEED_SECRET;
  if (env.NODE_ENV === 'production') {
    throw new Error('CHALLENGE_SEED_SECRET must be set in production (at least 16 characters).');
  }
  return DEV_SEED_SECRET;
}

/** The DATABASE_URL, or a clear error. Unit tests build the app without one. */
export function requireDatabaseUrl(env: Env): string {
  if (env.DATABASE_URL === undefined) {
    throw new Error('DATABASE_URL is not set. Copy .env.example to .env and run `pnpm db:up`.');
  }
  return env.DATABASE_URL;
}
