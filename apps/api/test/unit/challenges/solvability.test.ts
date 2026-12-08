// Every challenge must be solvable: its reference design passes every hidden seed with
// budget headroom, and its starter design is a valid submission that fails. Runs go
// through the same worker pool the verification job uses.
import { availableParallelism } from 'node:os';
import { validateChallengeDesign, validateDesign, type Design } from '@brownout/shared';
import { afterAll, describe, expect, it } from 'vitest';
import { CHALLENGES, type ChallengeDefinition } from '../../../src/challenges/definitions';
import { seedResult, verdict } from '../../../src/challenges/judge';
import { hiddenSeeds, maskedSeed } from '../../../src/challenges/seeds';
import { challengeSeedSecret, envSchema } from '../../../src/env';
import { SimPool } from '../../../src/sim/pool';

const SECRET = challengeSeedSecret(envSchema.parse({ NODE_ENV: 'test' }));
const pool = new SimPool({
  size: Math.max(2, Math.min(6, availableParallelism() - 2)),
  wallTimeoutMs: 300_000,
});
afterAll(() => pool.close());

function errors(design: Design, c: ChallengeDefinition): string[] {
  return [
    ...validateDesign(design, c.scenario).filter((i) => i.severity === 'error'),
    ...validateChallengeDesign(design, c.rules),
  ].map((i) => `${i.code}: ${i.message}`);
}

function runAll(design: Design, c: ChallengeDefinition, seeds: string[]) {
  return Promise.all(
    seeds.map(async (seed, i) =>
      seedResult(maskedSeed(i), await pool.run({ design, scenario: c.scenario, seed }), c.rules),
    ),
  );
}

// Start every run now so the pool stays busy across all challenges.
const runs = CHALLENGES.map((c) => {
  const seeds = hiddenSeeds(c.slug, SECRET);
  const reference = runAll(c.reference, c, seeds);
  // One failing seed already fails a submission.
  const starter = runAll(c.starter, c, seeds.slice(0, 1));
  // Settled here; each test awaits its own promise.
  reference.catch(() => {});
  starter.catch(() => {});
  return { c, reference, starter };
});

describe.each(runs)('challenge $c.slug', ({ c, reference, starter }) => {
  it('reference and starter are valid submissions', () => {
    expect(errors(c.reference, c)).toEqual([]);
    expect(errors(c.starter, c)).toEqual([]);
  });

  it('reference passes every hidden seed with at least 15% budget headroom', async () => {
    const results = await reference;
    const failing = results
      .filter((r) => !r.pass)
      .map((r) => ({ seed: r.seed, checks: r.checks.filter((k) => !k.pass) }));
    expect(failing).toEqual([]);
    const { passed, costPerHour } = verdict(results);
    expect(passed).toBe(true);
    expect(costPerHour * 1.15).toBeLessThanOrEqual(c.scenario.budgetPerHour ?? 0);
  }, 600_000);

  it('starter fails', async () => {
    expect(verdict(await starter).passed).toBe(false);
  }, 600_000);
});
