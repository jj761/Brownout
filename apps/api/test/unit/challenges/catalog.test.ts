import { challengeRulesSchema, scenarioSchema } from '@brownout/shared';
import { describe, expect, it } from 'vitest';
import { CHALLENGES } from '../../../src/challenges/definitions';
import { hiddenSeeds, HIDDEN_SEED_COUNT, PRACTICE_SEED } from '../../../src/challenges/seeds';

describe('challenge catalog', () => {
  it('has unique slugs and sort orders', () => {
    expect(new Set(CHALLENGES.map((c) => c.slug)).size).toBe(CHALLENGES.length);
    expect(new Set(CHALLENGES.map((c) => c.sortOrder)).size).toBe(CHALLENGES.length);
  });

  it('every scenario and rule set parses, and every scenario has a budget', () => {
    for (const c of CHALLENGES) {
      expect(() => scenarioSchema.parse(c.scenario)).not.toThrow();
      expect(() => challengeRulesSchema.parse(c.rules)).not.toThrow();
      expect(c.scenario.budgetPerHour).toBeGreaterThan(0);
    }
  });
});

describe('hidden seeds', () => {
  it('are stable for a secret and differ between secrets and slugs', () => {
    const a = hiddenSeeds('x', 'secret-one-0123456789');
    expect(a).toHaveLength(HIDDEN_SEED_COUNT);
    expect(hiddenSeeds('x', 'secret-one-0123456789')).toEqual(a);
    expect(hiddenSeeds('x', 'secret-two-0123456789')).not.toEqual(a);
    expect(hiddenSeeds('y', 'secret-one-0123456789')).not.toEqual(a);
    expect(new Set(a).size).toBe(HIDDEN_SEED_COUNT);
    expect(a).not.toContain(PRACTICE_SEED);
  });
});
