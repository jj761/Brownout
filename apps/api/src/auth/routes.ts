// /api/auth: GitHub OAuth, dev-login and logout.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { parseCookie, stringifySetCookie } from 'cookie';
import { eq } from 'drizzle-orm';
import { Router, type Response } from 'express';
import { z } from 'zod';
import type { Db } from '../db/client';
import { isUniqueViolation } from '../db/errors';
import { sessions, users, type UserRow } from '../db/schema';
import { toUserDto } from '../dto';
import type { Env } from '../env';
import { HttpError } from '../http/errors';
import type { GitHubApi } from './github';
import { clearSessionCookie, startSession, type SessionOptions } from './sessions';

const STATE_COOKIE = 'bo_oauth_state';
const STATE_TTL_S = 600;

/** GitHub's username rules: letters, digits and single inner hyphens, at most 39 chars. */
export const usernameSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/, 'Not a valid username');

const devLoginBody = z.strictObject({ username: usernameSchema });

export interface AuthDeps {
  db: Db;
  env: Env;
  github: GitHubApi;
  session: SessionOptions;
}

/** Finds the user for a GitHub account, or creates one (suffixing a taken username). */
export async function upsertGitHubUser(
  db: Db,
  gh: { id: number; login: string; avatarUrl: string | null },
): Promise<UserRow> {
  const [existing] = await db.select().from(users).where(eq(users.githubId, gh.id)).limit(1);
  if (existing !== undefined) {
    const [updated] = await db
      .update(users)
      .set({ avatarUrl: gh.avatarUrl })
      .where(eq(users.id, existing.id))
      .returning();
    return updated!;
  }
  for (let attempt = 0; attempt < 6; attempt++) {
    const username =
      attempt === 0
        ? gh.login
        : `${gh.login.slice(0, 34)}-${randomBytes(3).toString('hex').slice(0, 4)}`;
    try {
      const [created] = await db
        .insert(users)
        .values({ githubId: gh.id, username, avatarUrl: gh.avatarUrl })
        .returning();
      return created!;
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      // Another request may have created this GitHub user meanwhile.
      const [raced] = await db.select().from(users).where(eq(users.githubId, gh.id)).limit(1);
      if (raced !== undefined) return raced;
    }
  }
  throw new Error('Could not find a free username');
}

function setStateCookie(res: Response, value: string, secure: boolean, maxAge: number) {
  res.append(
    'Set-Cookie',
    stringifySetCookie({
      name: STATE_COOKIE,
      value,
      httpOnly: true,
      sameSite: 'lax',
      secure,
      path: '/api/auth',
      maxAge,
    }),
  );
}

function sameString(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function authRouter(deps: AuthDeps): Router {
  const { db, env, github, session } = deps;
  const router = Router();
  const callbackUrl = `${env.APP_ORIGIN}/api/auth/github/callback`;

  router.get('/github', (_req, res) => {
    if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) {
      throw new HttpError(503, 'GITHUB_NOT_CONFIGURED', 'GitHub login is not configured.');
    }
    const state = randomBytes(16).toString('base64url');
    setStateCookie(res, state, session.secure, STATE_TTL_S);
    const url = new URL('https://github.com/login/oauth/authorize');
    url.searchParams.set('client_id', env.GITHUB_CLIENT_ID);
    url.searchParams.set('redirect_uri', callbackUrl);
    url.searchParams.set('scope', 'read:user');
    url.searchParams.set('state', state);
    res.redirect(302, url.toString());
  });

  router.get('/github/callback', async (req, res) => {
    const failed = () => res.redirect(302, `${env.APP_ORIGIN}/?login=failed`);
    const expected = parseCookie(req.get('cookie') ?? '')[STATE_COOKIE];
    setStateCookie(res, '', session.secure, 0);
    const { code, state } = req.query;
    if (
      typeof code !== 'string' ||
      typeof state !== 'string' ||
      expected === undefined ||
      !sameString(state, expected)
    ) {
      return failed();
    }
    try {
      const token = await github.exchangeCode(code, callbackUrl);
      const gh = await github.fetchUser(token);
      const user = await upsertGitHubUser(db, gh);
      await startSession(db, res, user.id, session);
      res.redirect(302, `${env.APP_ORIGIN}/`);
    } catch (err) {
      req.log.warn({ err }, 'GitHub login failed');
      failed();
    }
  });

  // Only registered outside production: the route does not exist there at all.
  if (env.DEV_LOGIN && env.NODE_ENV !== 'production') {
    router.post('/dev-login', async (req, res) => {
      const { username } = devLoginBody.parse(req.body);
      const [user] = await db
        .insert(users)
        .values({ username })
        .onConflictDoUpdate({ target: users.username, set: { username } })
        .returning();
      await startSession(db, res, user!.id, session);
      res.json({ user: toUserDto(user!) });
    });
  }

  router.post('/logout', async (req, res) => {
    if (req.sessionId !== undefined) {
      await db.delete(sessions).where(eq(sessions.id, req.sessionId));
    }
    clearSessionCookie(res, session.secure);
    res.status(204).end();
  });

  return router;
}
