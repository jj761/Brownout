// Shared setup for integration tests against the `*_test` database.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPreset, type Design, type Scenario } from '@brownout/shared';
import { sql } from 'drizzle-orm';
import pino from 'pino';
import request from 'supertest';
import { createApp, type AppDeps } from '../../src/app';
import type { GitHubApi } from '../../src/auth/github';
import { createDatabase, type Database } from '../../src/db/client';
import { ALL_TABLES } from '../../src/db/schema';
import { envSchema, type Env } from '../../src/env';

export const ORIGIN = 'http://localhost:5173';

/** TEST_DATABASE_URL (or DATABASE_URL in CI), refusing anything but a `*_test` database. */
export function testDatabaseUrl(): string {
  const envFile = resolve(fileURLToPath(import.meta.url), '../../../../../.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (url === undefined) throw new Error('Set TEST_DATABASE_URL (see .env.example).');
  const name = new URL(url).pathname.slice(1);
  if (!name.endsWith('_test')) {
    throw new Error(`Refusing to run destructive tests against "${name}": use a *_test database.`);
  }
  return url;
}

export function testEnv(overrides: Record<string, string> = {}): Env {
  return envSchema.parse({
    NODE_ENV: 'test',
    DEV_LOGIN: 'true',
    APP_ORIGIN: ORIGIN,
    DATABASE_URL: testDatabaseUrl(),
    ...overrides,
  });
}

let shared: Database | null = null;

/** One pool per test file. */
export function testDatabase(): Database {
  shared ??= createDatabase(testDatabaseUrl(), { max: 4 });
  return shared;
}

export async function closeTestDatabase(): Promise<void> {
  await shared?.close();
  shared = null;
}

export async function truncateAll(database: Database): Promise<void> {
  await database.db.execute(sql.raw(`TRUNCATE ${ALL_TABLES.join(', ')} RESTART IDENTITY CASCADE`));
}

export const NO_LIMITS = { general: 1_000_000, auth: 1_000_000, submissionsPerHour: 1000 };

export function testApp(deps: Partial<AppDeps> = {}, env: Env = testEnv()) {
  return createApp(env, {
    database: testDatabase(),
    limits: NO_LIMITS,
    log: pino({ level: 'silent' }),
    ...deps,
  });
}

export type App = ReturnType<typeof testApp>;
export type Agent = ReturnType<typeof request.agent>;

/** A cookie-keeping client that sends the app's Origin, logged in as `username`. */
export async function loginAs(app: App, username: string): Promise<Agent> {
  const agent = request.agent(app).set('Origin', ORIGIN);
  const res = await agent.post('/api/auth/dev-login').send({ username });
  if (res.status !== 200) throw new Error(`dev-login failed: ${res.status} ${res.text}`);
  return agent;
}

/** An anonymous client with the app's Origin. */
export function anonymous(app: App): Agent {
  return request.agent(app).set('Origin', ORIGIN);
}

export function sample(): { graph: Design; scenario: Scenario } {
  const p = getPreset('hockey-stick')!;
  return { graph: p.design, scenario: p.scenario };
}

export const stubGitHub = (user: { id: number; login: string }): GitHubApi => ({
  exchangeCode: (code) =>
    code === 'good' ? Promise.resolve('token') : Promise.reject(new Error('bad code')),
  fetchUser: () => Promise.resolve({ ...user, avatarUrl: 'https://example.test/a.png' }),
});

/** The value of a Set-Cookie header for `name`, if the response set one. */
export function setCookie(res: { headers: Record<string, unknown> }, name: string) {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? (raw as string[]) : typeof raw === 'string' ? [raw] : [];
  return list.find((c) => c.startsWith(`${name}=`));
}
