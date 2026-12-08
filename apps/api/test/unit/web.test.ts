import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { envSchema } from '../../src/env';
import { findWebDist } from '../../src/http/web';

const env = envSchema.parse({ NODE_ENV: 'test' });
let dist: string;

beforeAll(() => {
  dist = mkdtempSync(join(tmpdir(), 'brownout-web-'));
  mkdirSync(join(dist, 'assets'));
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Brownout</title>');
  writeFileSync(join(dist, 'assets', 'index-abc123.js'), `console.log(${'"x",'.repeat(400)}1);`);
  writeFileSync(join(dist, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
});

afterAll(() => rmSync(dist, { recursive: true, force: true }));

describe('serving the web app', () => {
  const app = () => createApp(env, { webDist: dist });

  it('serves index.html for client-side routes, uncached', async () => {
    for (const path of ['/', '/play', '/challenges/retry-storm-survivor/leaderboard']) {
      const res = await request(app()).get(path);
      expect(res.status, path).toBe(200);
      expect(res.text).toContain('<title>Brownout</title>');
      expect(res.headers['cache-control']).toBe('no-cache');
    }
  });

  it('caches fingerprinted assets for a year and compresses them', async () => {
    const res = await request(app()).get('/assets/index-abc123.js').set('Accept-Encoding', 'gzip');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(res.headers['content-encoding']).toBe('gzip');
  });

  it('serves other files without long caching', async () => {
    const res = await request(app()).get('/favicon.svg');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-cache');
  });

  it('answers 404 for a missing asset instead of the app', async () => {
    const res = await request(app()).get('/assets/index-old.js');
    expect(res.status).toBe(404);
  });

  it('keeps unknown API routes as JSON 404s', async () => {
    const res = await request(app()).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('does not answer other methods with the app', async () => {
    const res = await request(app()).post('/play').set('Content-Type', 'application/json');
    expect(res.status).toBe(404);
  });
});

describe('findWebDist', () => {
  it('uses WEB_DIST when it holds a build', () => {
    expect(findWebDist(dist, '/nowhere')).toBe(dist);
  });

  it('finds nothing when there is no build', () => {
    expect(findWebDist(join(dist, 'missing'), '/nowhere')).toBeNull();
  });
});
