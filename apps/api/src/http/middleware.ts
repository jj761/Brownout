// Cross-cutting middleware: CSRF origin check, rate limits and request logging.
import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import pino, { type Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import type { Env } from '../env';
import { HttpError } from './errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF guard: a state-changing request must come from the app's own
 * origin and declare a JSON body. A cross-site form cannot set either, and with
 * SameSite=Lax cookies that is enough.
 */
export function originCheck(appOrigin: string): RequestHandler {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    if (req.get('origin') !== appOrigin) {
      throw new HttpError(403, 'ORIGIN_REJECTED', 'Requests must come from the app itself.');
    }
    const type = (req.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    if (type !== 'application/json') {
      throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send Content-Type: application/json.');
    }
    next();
  };
}

export interface RateLimits {
  /** Requests per IP per 5 minutes, across the API. */
  general: number;
  /** Requests per IP per 15 minutes on /api/auth (dev-login excepted). */
  auth: number;
  /** Challenge submissions per user per hour, counted in the database. */
  submissionsPerHour: number;
}

export const DEFAULT_LIMITS: RateLimits = { general: 300, auth: 20, submissionsPerHour: 10 };

function limiter(
  windowMs: number,
  limit: number,
  skip?: (path: string) => boolean,
): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: (req) => (skip ? skip(req.path) : false),
    handler: (_req, res) => {
      res.status(429).json({
        error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again later.' },
      });
    },
  });
}

export function generalLimiter(limits: RateLimits): RequestHandler {
  return limiter(5 * 60_000, limits.general);
}

/** Dev-login exists only outside production, where it is how tests and agents log in. */
export function authLimiter(limits: RateLimits): RequestHandler {
  return limiter(15 * 60_000, limits.auth, (path) => path === '/dev-login');
}

export function createLogger(env: Env): Logger {
  if (env.NODE_ENV === 'test') return pino({ level: 'silent' });
  if (env.NODE_ENV === 'development') {
    return pino({
      level: 'info',
      transport: { target: 'pino-pretty', options: { singleLine: true, ignore: 'pid,hostname' } },
    });
  }
  return pino({ level: 'info' });
}

/** One line per request: method, path, status and time. Never headers (cookies). */
export function requestLogger(log: Logger): RequestHandler {
  return pinoHttp({
    logger: log,
    autoLogging: { ignore: (req) => req.url === '/api/health' },
    serializers: {
      req: (req: { method: string; url: string }) => ({ method: req.method, url: req.url }),
      res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
    },
    customLogLevel: (_req, res, err) =>
      err !== undefined || res.statusCode >= 500
        ? 'error'
        : res.statusCode >= 400
          ? 'warn'
          : 'info',
  });
}
