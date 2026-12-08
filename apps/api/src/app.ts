// Express app factory. `createApp` is what the server and the tests both run; the
// database and GitHub client are passed in so tests can use their own.
import { sql } from 'drizzle-orm';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { gitHubApi, noGitHub, type GitHubApi } from './auth/github';
import { authRouter } from './auth/routes';
import { loadUser, type SessionOptions } from './auth/sessions';
import type { Database } from './db/client';
import { toUserDto } from './dto';
import type { Env } from './env';
import { errorHandler, routeNotFound } from './http/errors';
import { webApp } from './http/web';
import {
  authLimiter,
  createLogger,
  DEFAULT_LIMITS,
  generalLimiter,
  originCheck,
  requestLogger,
  type RateLimits,
} from './http/middleware';
import type { SubmissionEvents } from './realtime/notify';
import { challengesRouter } from './routes/challenges';
import { designsRouter } from './routes/designs';
import { snapshotsRouter } from './routes/snapshots';
import { submissionsRouter } from './routes/submissions';

export interface AppDeps {
  /** Without a database only /api/health is served (unit tests). */
  database?: Database;
  github?: GitHubApi;
  limits?: RateLimits;
  /** Clock for session expiry. */
  now?: () => Date;
  log?: Logger;
  /** Queues a submission for verification. Without it, submitting answers 503. */
  enqueueVerification?: (submissionId: string) => Promise<void>;
  /** Submission change notifications. Without it, the live stream answers 503. */
  events?: SubmissionEvents;
  /** The built web app to serve for every non-API path (production: one origin). */
  webDist?: string;
}

export function createApp(env: Env, deps: AppDeps = {}): Express {
  const production = env.NODE_ENV === 'production';
  const log = deps.log ?? createLogger(env);
  const limits = deps.limits ?? DEFAULT_LIMITS;
  const app = express();
  app.disable('x-powered-by');
  // Behind one proxy in production (M8), so rate limits see the client IP.
  if (production) app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: { 'img-src': ["'self'", 'data:', 'https://avatars.githubusercontent.com'] },
      },
    }),
  );
  app.use(requestLogger(log));
  app.use('/api', generalLimiter(limits));
  // Before body parsing: a cross-site request is refused before its body is read.
  app.use('/api', originCheck(env.APP_ORIGIN));
  app.use(express.json({ limit: '300kb' }));

  const database = deps.database;

  app.get('/api/health', async (_req, res) => {
    if (database !== undefined) await database.db.execute(sql`select 1`);
    res.json({ ok: true });
  });

  if (database !== undefined) {
    const { db } = database;
    const now = deps.now ?? (() => new Date());
    const session: SessionOptions = { secure: production, now };
    const github =
      deps.github ??
      (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
        ? gitHubApi(env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET)
        : noGitHub);

    app.use('/api', loadUser(db, session));
    app.use('/api/auth', authLimiter(limits), authRouter({ db, env, github, session }));
    app.get('/api/me', (req, res) => {
      res.json({ user: req.user === undefined ? null : toUserDto(req.user) });
    });
    app.use('/api/designs', designsRouter(db));
    app.use('/api/snapshots', snapshotsRouter(db));
    app.use(
      '/api/challenges',
      challengesRouter({
        db,
        now,
        submissionsPerHour: limits.submissionsPerHour,
        ...(deps.enqueueVerification ? { enqueueVerification: deps.enqueueVerification } : {}),
      }),
    );
    app.use(
      '/api/submissions',
      submissionsRouter({ db, ...(deps.events ? { events: deps.events } : {}) }),
    );
  }

  app.use('/api', routeNotFound);
  if (deps.webDist !== undefined) app.use(webApp(deps.webDist));
  app.use(errorHandler({ production, log }));
  return app;
}
