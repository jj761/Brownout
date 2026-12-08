// Thundering Herd: a cold cache stampedes a database sized for misses.
import { getPreset } from '@brownout/shared';
import { describe, expect, it } from 'vitest';
import type { FullRun } from '../helpers';
import { sum } from '../helpers';
import { SCENARIO_SEEDS, correlation, lazy, perSecond, runBoth } from './metrics';

const preset = getPreset('thundering-herd')!;

/** Root failures per second. */
const failures = (r: FullRun) => perSecond(r.global('rootsFailed'));
/** Cache hit ratio per second (mean of its 100 ms frames). */
const hitRatio = (r: FullRun) => perSecond(r.node('cache', 'extraA')).map((v) => v / 10);

describe.each(SCENARIO_SEEDS)('Thundering Herd, seed %s', (seed) => {
  const runs = lazy(() => runBoth(preset, seed));

  it('healthy before the cache crash at 20 s (~95% hits, no errors)', () => {
    const r = runs().broken;
    expect(sum(failures(r).slice(5, 20))).toBe(0);
    expect(hitRatio(r)[19]).toBeGreaterThan(0.9);
  });

  it('database arrivals spike over 4× and errors spike after the cache restarts cold', () => {
    const r = runs().broken;
    const db = r.node('db', 'arrivals'); // per 100 ms frame
    const before = sum(db.slice(100, 200)) / 100;
    expect(Math.max(...db.slice(220, 250))).toBeGreaterThan(4 * before);
    expect(sum(failures(r).slice(20, 40))).toBeGreaterThan(2000);
  });

  it('recovery tracks the cache warming back up', () => {
    const r = runs().broken;
    // Seconds 23–58: the more the cache hits, the fewer requests fail.
    expect(correlation(hitRatio(r).slice(23, 58), failures(r).slice(23, 58))).toBeLessThan(-0.6);
    expect(sum(failures(r).slice(55))).toBe(0); // recovered by the end
  });

  it('fixed: a rate limiter in front of the database means far fewer errors', () => {
    const { broken, fixed } = runs();
    const after = (r: FullRun) => sum(failures(r).slice(20));
    expect(after(fixed)).toBeLessThan(0.7 * after(broken));
  });
});
