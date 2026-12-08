import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { hashToken, SESSION_COOKIE } from '../../src/auth/sessions';
import { sessions, users } from '../../src/db/schema';
import {
  anonymous,
  closeTestDatabase,
  loginAs,
  NO_LIMITS,
  ORIGIN,
  setCookie,
  stubGitHub,
  testApp,
  testDatabase,
  testEnv,
  truncateAll,
} from './support';

const DAY = 24 * 3600_000;

beforeEach(() => truncateAll(testDatabase()));
afterAll(() => closeTestDatabase());

describe('health', () => {
  it('pings the database', async () => {
    const res = await request(testApp()).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });
});

describe('dev-login and sessions', () => {
  it('logs in, sets an httpOnly session cookie and shows the user on /me', async () => {
    const app = testApp();
    const res = await anonymous(app).post('/api/auth/dev-login').send({ username: 'ada' });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ username: 'ada', avatarUrl: null });
    const cookie = setCookie(res, SESSION_COOKIE)!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).not.toMatch(/Secure/i);

    const agent = await loginAs(app, 'ada');
    const me = await agent.get('/api/me');
    expect(me.body.user.username).toBe('ada');
    expect(me.body.user.id).toBe(res.body.user.id);
  });

  it('stores only the sha256 of the token', async () => {
    const res = await anonymous(testApp()).post('/api/auth/dev-login').send({ username: 'ada' });
    const token = /bo_session=([^;]+)/.exec(setCookie(res, SESSION_COOKIE)!)![1]!;
    const rows = await testDatabase().db.select().from(sessions);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe(hashToken(token));
    expect(rows[0]!.id).not.toContain(token);
  });

  it('rejects invalid usernames', async () => {
    const app = testApp();
    for (const username of ['', '-x', 'a b', 'x'.repeat(40), 'a--b']) {
      const res = await anonymous(app).post('/api/auth/dev-login').send({ username });
      expect(res.status, username).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('/me is null without a session', async () => {
    const res = await request(testApp()).get('/api/me');
    expect(res.body).toEqual({ user: null });
  });

  it('logout deletes the session and clears the cookie', async () => {
    const app = testApp();
    const agent = await loginAs(app, 'ada');
    const res = await agent.post('/api/auth/logout').set('Content-Type', 'application/json');
    expect(res.status).toBe(204);
    expect(setCookie(res, SESSION_COOKIE)).toMatch(/Expires=Thu, 01 Jan 1970/);
    expect(await testDatabase().db.select().from(sessions)).toHaveLength(0);
    expect((await agent.get('/api/me')).body.user).toBeNull();
  });

  it('expires sessions after 30 days and deletes them', async () => {
    // Starts at the real time: the test client drops cookies whose expiry has passed.
    let now = new Date();
    const app = testApp({ now: () => now });
    const agent = await loginAs(app, 'ada');
    now = new Date(now.getTime() + 31 * DAY);
    const me = await agent.get('/api/me');
    expect(me.body.user).toBeNull();
    expect(await testDatabase().db.select().from(sessions)).toHaveLength(0);
  });

  it('extends a session with fewer than 15 days left', async () => {
    const start = new Date();
    let now = start;
    const app = testApp({ now: () => now });
    const agent = await loginAs(app, 'ada');

    now = new Date(start.getTime() + 10 * DAY);
    const early = await agent.get('/api/me');
    expect(early.body.user.username).toBe('ada');
    expect(setCookie(early, SESSION_COOKIE)).toBeUndefined();

    now = new Date(start.getTime() + 20 * DAY);
    const late = await agent.get('/api/me');
    expect(late.body.user.username).toBe('ada');
    expect(setCookie(late, SESSION_COOKIE)).toBeDefined();
    const [row] = await testDatabase().db.select().from(sessions);
    expect(row!.expiresAt.getTime()).toBe(now.getTime() + 30 * DAY);
  });

  it('ignores unknown session tokens', async () => {
    const res = await request(testApp()).get('/api/me').set('Cookie', `${SESSION_COOKIE}=forged`);
    expect(res.body.user).toBeNull();
  });

  it('dev-login does not exist in production', async () => {
    const app = testApp({}, testEnv({ NODE_ENV: 'production' }));
    const res = await anonymous(app).post('/api/auth/dev-login').send({ username: 'ada' });
    expect(res.status).toBe(404);
  });

  it('dev-login does not exist unless DEV_LOGIN is set', async () => {
    const app = testApp({}, testEnv({ DEV_LOGIN: 'false' }));
    const res = await anonymous(app).post('/api/auth/dev-login').send({ username: 'ada' });
    expect(res.status).toBe(404);
  });
});

describe('CSRF origin check', () => {
  it('refuses mutations from another origin or without one', async () => {
    const app = testApp();
    const foreign = await request(app)
      .post('/api/auth/dev-login')
      .set('Origin', 'https://evil.example')
      .send({ username: 'ada' });
    expect(foreign.status).toBe(403);
    expect(foreign.body.error.code).toBe('ORIGIN_REJECTED');
    const none = await request(app).post('/api/auth/dev-login').send({ username: 'ada' });
    expect(none.status).toBe(403);
  });

  it('refuses non-JSON bodies', async () => {
    const res = await request(testApp())
      .post('/api/auth/dev-login')
      .set('Origin', ORIGIN)
      .type('form')
      .send('username=ada');
    expect(res.status).toBe(415);
  });
});

describe('GitHub OAuth', () => {
  const configured = testEnv({ GITHUB_CLIENT_ID: 'cid', GITHUB_CLIENT_SECRET: 'secret' });

  it('answers 503 when GitHub is not configured', async () => {
    const res = await request(testApp()).get('/api/auth/github');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('GITHUB_NOT_CONFIGURED');
  });

  it('redirects to GitHub with a state that is also set as a cookie', async () => {
    const res = await request(testApp({}, configured)).get('/api/auth/github');
    expect(res.status).toBe(302);
    const url = new URL(res.headers.location as string);
    expect(url.origin + url.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(url.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/api/auth/github/callback`);
    expect(url.searchParams.get('scope')).toBe('read:user');
    const state = url.searchParams.get('state')!;
    expect(setCookie(res, 'bo_oauth_state')).toContain(`bo_oauth_state=${state}`);
  });

  async function callback(app: ReturnType<typeof testApp>, code: string, tamper = false) {
    const agent = request.agent(app);
    const start = await agent.get('/api/auth/github');
    const state = new URL(start.headers.location as string).searchParams.get('state')!;
    return agent.get(
      `/api/auth/github/callback?code=${code}&state=${tamper ? `${state}x` : state}`,
    );
  }

  it('creates the user and a session on a valid callback', async () => {
    const app = testApp({ github: stubGitHub({ id: 42, login: 'octo' }) }, configured);
    const res = await callback(app, 'good');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(`${ORIGIN}/`);
    expect(setCookie(res, SESSION_COOKIE)).toBeDefined();
    const [user] = await testDatabase().db.select().from(users).where(eq(users.githubId, 42));
    expect(user).toMatchObject({ username: 'octo', avatarUrl: 'https://example.test/a.png' });
  });

  it('rejects a wrong state or a failed code exchange', async () => {
    const app = testApp({ github: stubGitHub({ id: 42, login: 'octo' }) }, configured);
    for (const res of [await callback(app, 'good', true), await callback(app, 'bad')]) {
      expect(res.status).toBe(302);
      expect(res.headers.location).toBe(`${ORIGIN}/?login=failed`);
      expect(setCookie(res, SESSION_COOKIE)).toBeUndefined();
    }
    expect(await testDatabase().db.select().from(users)).toHaveLength(0);
  });

  it('suffixes a username that is already taken and reuses the account later', async () => {
    const app = testApp({ github: stubGitHub({ id: 7, login: 'ada' }) }, configured);
    await loginAs(app, 'ada'); // a dev-login user holds "ada"
    await callback(app, 'good');
    await callback(app, 'good');
    const rows = await testDatabase().db.select().from(users).where(eq(users.githubId, 7));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.username).toMatch(/^ada-[0-9a-f]{4}$/);
  });
});

describe('rate limits', () => {
  it('limits /api/auth requests per IP', async () => {
    const app = testApp({ limits: { ...NO_LIMITS, general: 1000, auth: 2 } });
    const codes: number[] = [];
    for (let i = 0; i < 3; i++) codes.push((await request(app).get('/api/auth/github')).status);
    expect(codes).toEqual([503, 503, 429]);
  });

  it('does not count dev-login against the auth limit', async () => {
    const app = testApp({ limits: { ...NO_LIMITS, general: 1000, auth: 1 } });
    for (let i = 0; i < 3; i++) await loginAs(app, `u${i}`);
  });
});
