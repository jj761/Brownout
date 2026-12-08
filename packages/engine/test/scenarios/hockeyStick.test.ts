// The Hockey Stick: latency explodes near saturation, not linearly.
import { getPreset } from '@brownout/shared';
import { describe, expect, it } from 'vitest';
import type { FullRun } from '../helpers';
import { SCENARIO_SEEDS, lazy, meanOver, okQuantile, runBoth, sentIn } from './metrics';

const preset = getPreset('hockey-stick')!;

const early = (r: FullRun) => okQuantile(sentIn(r.roots, 0, 12_000), 0.99); // first 20%
const late = (r: FullRun) => okQuantile(sentIn(r.roots, 54_000, 60_000), 0.99); // last 10%

describe.each(SCENARIO_SEEDS)('The Hockey Stick, seed %s', (seed) => {
  const runs = lazy(() => runBoth(preset, seed));

  it('p99 in the last 10% is over 8× the p99 of the first 20%', () => {
    const r = runs().broken;
    expect(late(r) / early(r)).toBeGreaterThan(8);
    expect(r.summary.roots.failed).toBe(0); // slow, not failing
  });

  it('at the knee (first second with p99 > 3× baseline), utilization is above 0.85', () => {
    const r = runs().broken;
    const base = early(r);
    let knee = -1;
    for (let s = 0; s < 60 && knee < 0; s++) {
      if (okQuantile(sentIn(r.roots, s * 1000, (s + 1) * 1000), 0.99) > 3 * base) knee = s;
    }
    expect(knee).toBeGreaterThan(40); // flat for most of the ramp
    expect(meanOver(r.node('api', 'utilization'), knee * 1000, (knee + 1) * 1000)).toBeGreaterThan(
      0.85,
    );
  });

  it('fixed: a third replica keeps p99 flat through the peak', () => {
    const r = runs().fixed;
    expect(late(r) / early(r)).toBeLessThan(1.5);
  });
});
