// Serves the built web app (apps/web/dist) from the API, so production is a single origin:
// cookies, the Origin check and the OAuth callback need no cross-origin setup.
import { existsSync } from 'node:fs';
import { join, sep } from 'node:path';
import compression from 'compression';
import express, { type RequestHandler, type Router } from 'express';

const ASSETS = `${sep}assets${sep}`;

/** The web build, if there is one: `WEB_DIST`, else apps/web/dist next to this package. */
export function findWebDist(configured: string | undefined, fromDir: string): string | null {
  const dir = configured ?? join(fromDir, '..', '..', 'web', 'dist');
  return existsSync(join(dir, 'index.html')) ? dir : null;
}

/**
 * Static files, then index.html for any other GET (client-side routes). Mounted after the
 * API routes, so `/api` never reaches it. Compression applies here only: the API's
 * server-sent event streams must not be buffered.
 */
export function webApp(dir: string): Router {
  const router = express.Router();
  router.use(compression());
  router.use(
    express.static(dir, {
      index: false,
      setHeaders(res, path) {
        // Vite fingerprints everything under assets/, so it never changes.
        res.setHeader(
          'Cache-Control',
          path.includes(ASSETS) ? 'public, max-age=31536000, immutable' : 'no-cache',
        );
      },
    }),
  );
  const spa: RequestHandler = (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    // A missing build file is a 404, not the app: a stale chunk must fail to load.
    if (req.path.startsWith('/assets/')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(join(dir, 'index.html'));
  };
  router.use(spa);
  return router;
}
