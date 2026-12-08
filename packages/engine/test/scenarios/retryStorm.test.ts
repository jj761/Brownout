// Retry Storm: a metastable failure that outlives its trigger.
import { getPreset } from '@brownout/shared';
import { describe, expect, it } from 'vitest';
import { SCENARIO_SEEDS, lazy, runBoth, sentIn, successRatio } from './metrics';

const preset = getPreset('retry-storm')!;

describe.each(SCENARIO_SEEDS)('Retry Storm, seed %s', (seed) => {
  const runs = lazy(() => runBoth(preset, seed));

  it('healthy before the database slows down at 20 s', () => {
    const { broken, fixed } = runs();
    expect(successRatio(sentIn(broken.roots, 5000, 19_000))).toBeGreaterThan(0.999);
    expect(successRatio(sentIn(fixed.roots, 5000, 19_000))).toBeGreaterThan(0.999);
  });

  it('does not recover after the fault ends: success < 50% over 30–90 s', () => {
    // Roots sent in the last 2 s may still be in flight at 90 s.
    expect(successRatio(sentIn(runs().broken.roots, 30_000, 88_000))).toBeLessThan(0.5);
  });

  it('fixed: success > 95% within 15 s of the fault ending', () => {
    expect(successRatio(sentIn(runs().fixed.roots, 45_000, 88_000))).toBeGreaterThan(0.95);
  });
});
