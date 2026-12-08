// Session cookies: a random 32-byte token in an httpOnly cookie; the
// database keeps only its sha256. Sessions last 30 days and are extended when fewer
// than 15 remain.
import { createHash, randomBytes } from 'node:crypto';
import { parseCookie, stringifySetCookie } from 'cookie';
import { eq } from 'drizzle-orm';
import type { RequestHandler, Response } from 'express';
import type { Db } from '../db/client';
import { sessions, users, type UserRow } from '../db/schema';
import { unauthenticated } from '../http/errors';

export const SESSION_COOKIE = 'bo_session';
export const SESSION_TTL_MS = 30 * 24 * 3600_000;
export const EXTEND_BELOW_MS = 15 * 24 * 3600_000;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: UserRow;
      /** sha256 of the session token, when a valid session was presented. */
      sessionId?: string;
    }
  }
}

export interface SessionOptions {
  /** Secure cookies (production). */
  secure: boolean;
  /** Clock, injectable for expiry tests. */
  now: () => Date;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function setSessionCookie(res: Response, token: string, expires: Date, secure: boolean) {
  res.append(
    'Set-Cookie',
    stringifySetCookie({
      name: SESSION_COOKIE,
      value: token,
      httpOnly: true,
      sameSite: 'lax',
      secure,
      path: '/',
      expires,
    }),
  );
}

export function clearSessionCookie(res: Response, secure: boolean) {
  res.append(
    'Set-Cookie',
    stringifySetCookie({
      name: SESSION_COOKIE,
      value: '',
      httpOnly: true,
      sameSite: 'lax',
      secure,
      path: '/',
      expires: new Date(0),
    }),
  );
}

/** Creates a session for `userId` and sets its cookie. */
export async function startSession(
  db: Db,
  res: Response,
  userId: string,
  opts: SessionOptions,
): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(opts.now().getTime() + SESSION_TTL_MS);
  await db.insert(sessions).values({ id: hashToken(token), userId, expiresAt });
  setSessionCookie(res, token, expiresAt, opts.secure);
}

export function readSessionToken(cookieHeader: string | undefined): string | undefined {
  if (cookieHeader === undefined) return undefined;
  const token = parseCookie(cookieHeader)[SESSION_COOKIE];
  return token === undefined || token.length === 0 ? undefined : token;
}

/** Sets `req.user` from a valid session cookie; clears expired or unknown ones. */
export function loadUser(db: Db, opts: SessionOptions): RequestHandler {
  return async (req, res, next) => {
    const token = readSessionToken(req.get('cookie'));
    if (token === undefined) return next();
    const id = hashToken(token);
    const [row] = await db
      .select({ session: sessions, user: users })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(eq(sessions.id, id))
      .limit(1);
    const now = opts.now();
    if (row === undefined || row.session.expiresAt <= now) {
      if (row !== undefined) await db.delete(sessions).where(eq(sessions.id, id));
      clearSessionCookie(res, opts.secure);
      return next();
    }
    if (row.session.expiresAt.getTime() - now.getTime() < EXTEND_BELOW_MS) {
      const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
      await db.update(sessions).set({ expiresAt }).where(eq(sessions.id, id));
      setSessionCookie(res, token, expiresAt, opts.secure);
    }
    req.user = row.user;
    req.sessionId = id;
    next();
  };
}

export const requireUser: RequestHandler = (req, _res, next) => {
  if (req.user === undefined) throw unauthenticated();
  next();
};

/** The logged-in user; only call behind `requireUser`. */
export function currentUser(req: { user?: UserRow }): UserRow {
  if (req.user === undefined) throw unauthenticated();
  return req.user;
}
