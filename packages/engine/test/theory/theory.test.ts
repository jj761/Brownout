import type { RunSummary } from '@brownout/shared';
import { describe, expect, it } from 'vitest';
import { THEORY_CASES, evaluateCheck, runCase } from './cases';

describe.each(THEORY_CASES)('$title', (c) => {
  let runs: RunSummary[] | undefined;
  const getRuns = () => (runs ??= runCase(c));

  it.each(c.checks)('$label within $tolerance relative error (5 seeds)', (check) => {
    const r = evaluateCheck(check, getRuns());
    expect(Number.isFinite(r.sim)).toBe(true);
    expect(r.relError, `sim ${r.sim} vs theory ${r.theory}`).toBeLessThanOrEqual(check.tolerance);
  });
});
