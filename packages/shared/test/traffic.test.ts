import { describe, expect, it } from 'vitest';
import { maxRate, rateAt, type TrafficShapeLike } from '../src/index';

describe('traffic shapes', () => {
  it('constant', () => {
    const s: TrafficShapeLike = { kind: 'constant', rps: 250 };
    expect(rateAt(s, 0)).toBe(250);
    expect(rateAt(s, 1e6)).toBe(250);
    expect(maxRate(s)).toBe(250);
  });

  it('ramp interpolates linearly and holds at both ends', () => {
    const s: TrafficShapeLike = {
      kind: 'ramp',
      fromRps: 100,
      toRps: 1100,
      startMs: 1000,
      endMs: 11_000,
    };
    expect(rateAt(s, 0)).toBe(100);
    expect(rateAt(s, 6000)).toBe(600);
    expect(rateAt(s, 20_000)).toBe(1100);
    expect(maxRate(s)).toBe(1100);
  });

  it('spike ramps up, holds, and ramps back down', () => {
    const s: TrafficShapeLike = {
      kind: 'spike',
      baseRps: 100,
      peakRps: 1100,
      startMs: 1000,
      rampMs: 1000,
      holdMs: 2000,
    };
    expect(rateAt(s, 500)).toBe(100);
    expect(rateAt(s, 1500)).toBe(600);
    expect(rateAt(s, 3000)).toBe(1100);
    expect(rateAt(s, 4500)).toBe(600);
    expect(rateAt(s, 6000)).toBe(100);
    expect(maxRate(s)).toBe(1100);
  });

  it('steps use the latest step, 0 before the first', () => {
    const s: TrafficShapeLike = {
      kind: 'steps',
      steps: [
        { atMs: 1000, rps: 10 },
        { atMs: 2000, rps: 30 },
      ],
    };
    expect(rateAt(s, 0)).toBe(0);
    expect(rateAt(s, 1000)).toBe(10);
    expect(rateAt(s, 2500)).toBe(30);
    expect(maxRate(s)).toBe(30);
  });

  it('diurnal oscillates between min and max', () => {
    const s: TrafficShapeLike = { kind: 'diurnal', minRps: 100, maxRps: 300, periodMs: 10_000 };
    expect(rateAt(s, 0)).toBeCloseTo(100);
    expect(rateAt(s, 5000)).toBeCloseTo(300);
    expect(rateAt(s, 10_000)).toBeCloseTo(100);
    expect(maxRate(s)).toBe(300);
  });
});
