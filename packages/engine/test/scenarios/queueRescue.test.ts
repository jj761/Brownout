// Queue to the Rescue: absorbing a write spike with a durable queue.
import { getPreset } from '@brownout/shared';
import { describe, expect, it } from 'vitest';
import { SCENARIO_SEEDS, lazy, perSecond, runBoth, sentIn, successRatio } from './metrics';

const preset = getPreset('queue-rescue')!;

describe.each(SCENARIO_SEEDS)('Queue to the Rescue, seed %s', (seed) => {
  const runs = lazy(() => runBoth(preset, seed));

  it('synchronous writes: fine at 500 rps, over 30% errors during the 5,000 rps spike', () => {
    const r = runs().broken;
    expect(successRatio(sentIn(r.roots, 5000, 19_000))).toBeGreaterThan(0.999);
    expect(1 - successRatio(sentIn(r.roots, 20_000, 30_500))).toBeGreaterThan(0.3);
  });

  it('queued writes: producers succeed > 99% throughout', () => {
    expect(runs().fixed.summary.successRatio!).toBeGreaterThan(0.99);
  });

  it('the backlog rises during the spike and drains afterwards', () => {
    const r = runs().fixed;
    const backlog = r.node('queue', 'extraA'); // per 100 ms frame
    const peak = Math.max(...backlog);
    const peakAt = backlog.indexOf(peak) / 10; // seconds
    expect(peak).toBeGreaterThan(20_000);
    expect(peakAt).toBeGreaterThan(25);
    expect(peakAt).toBeLessThan(35);
    expect(backlog.at(-1)).toBe(0);
    expect(r.summary.nodes.find((n) => n.id === 'queue')!.queue!.backlogAtEnd).toBe(0);
  });

  it('the oldest message age peaks, then returns to about zero', () => {
    const r = runs().fixed;
    const age = r.node('queue', 'extraB'); // ms
    expect(Math.max(...age)).toBeGreaterThan(20_000);
    expect(age.at(-1)!).toBeLessThan(1000);
  });

  it('the database never runs past what it can sustain', () => {
    const util = perSecond(runs().fixed.node('db', 'utilization')).map((v) => v / 10);
    expect(Math.max(...util)).toBeLessThan(0.95);
  });
});
