import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { envSchema } from '../../src/env';

const env = envSchema.parse({ NODE_ENV: 'test' });

describe('GET /api/health', () => {
  it('returns ok', async () => {
    const res = await request(createApp(env)).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('returns JSON 404 for unknown API routes', async () => {
    const res = await request(createApp(env)).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

describe('env', () => {
  it('applies defaults', () => {
    expect(env.API_PORT).toBe(3001);
    expect(env.DEV_LOGIN).toBe(false);
    expect(env.APP_ORIGIN).toBe('http://localhost:5173');
  });

  it('rejects an invalid port', () => {
    expect(envSchema.safeParse({ API_PORT: 'abc' }).success).toBe(false);
  });
});
