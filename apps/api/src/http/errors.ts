// API errors: every failure leaves as `{ error: { code, message, details? } }`.
import type { ApiErrorBody } from '@brownout/shared';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { Logger } from 'pino';
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Not found') => new HttpError(404, 'NOT_FOUND', what);
export const unauthenticated = () => new HttpError(401, 'UNAUTHENTICATED', 'Log in first.');

function body(code: string, message: string, details?: unknown): ApiErrorBody {
  return details === undefined
    ? { error: { code, message } }
    : { error: { code, message, details } };
}

export const routeNotFound: RequestHandler = (_req, res) => {
  res.status(404).json(body('NOT_FOUND', 'Route not found'));
};

/** body-parser errors carry a `type` and an HTTP status. */
function parserError(err: unknown): { status: number; type: string } | null {
  if (typeof err !== 'object' || err === null) return null;
  const e = err as { type?: unknown; status?: unknown };
  return typeof e.type === 'string' && typeof e.status === 'number'
    ? { status: e.status, type: e.type }
    : null;
}

export function errorHandler(opts: { production: boolean; log: Logger }): ErrorRequestHandler {
  return (err: unknown, _req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json(body(err.code, err.message, err.details));
      return;
    }
    if (err instanceof ZodError) {
      const issues = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
      res.status(400).json(body('VALIDATION_ERROR', 'The request is not valid.', { issues }));
      return;
    }
    const parsed = parserError(err);
    if (parsed !== null && parsed.status < 500) {
      const code = parsed.type === 'entity.too.large' ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST';
      res.status(parsed.status).json(body(code, err instanceof Error ? err.message : code));
      return;
    }
    opts.log.error({ err }, 'unhandled error');
    const message =
      opts.production || !(err instanceof Error) ? 'Internal server error' : err.message;
    res.status(500).json(body('INTERNAL', message));
  };
}
