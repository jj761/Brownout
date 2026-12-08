import { describe, expect, it } from 'vitest';
import { challengeSeedSecret, loadEnv } from '../../src/env';

describe('loadEnv', () => {
  it('treats empty values as unset, as .env.example leaves them', () => {
    const env = loadEnv({
      CHALLENGE_SEED_SECRET: '',
      GITHUB_CLIENT_ID: '',
      GITHUB_CLIENT_SECRET: '',
      DEV_LOGIN: 'true',
    });
    expect(env.CHALLENGE_SEED_SECRET).toBeUndefined();
    expect(env.GITHUB_CLIENT_ID).toBeUndefined();
    expect(challengeSeedSecret(env)).toMatch(/.{16,}/);
  });

  it('still rejects a seed secret that is set but too short', () => {
    expect(() => loadEnv({ CHALLENGE_SEED_SECRET: 'short' })).toThrow(/CHALLENGE_SEED_SECRET/);
  });

  it('requires the seed secret in production', () => {
    expect(() => challengeSeedSecret(loadEnv({ NODE_ENV: 'production' }))).toThrow(/production/);
  });
});
