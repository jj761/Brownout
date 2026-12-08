import { describe, expect, it } from 'vitest';
import { rateAt, type TrafficShape } from '@brownout/shared';
import { RngFactory } from '../src/core/rng';
import { ArrivalProcess } from '../src/traffic/arrivals';

describe('arrivals (thinning)', () => {
  it('constant 1,000 rps over 100 s: count within 1% and exponential gaps (CV ≈ 1)', () => {
    for (const seed of ['a1', 'a2', 'a3', 'a4', 'a5']) {
      const p = new ArrivalProcess(
        { kind: 'constant', rps: 1000 },
        new RngFactory(seed).stream('traffic.arrivals'),
        100_000,
      );
      const gaps: number[] = [];
      let t = 0;
      for (;;) {
        const next = p.next(t);
        if (next === Infinity) break;
        gaps.push(next - t);
        t = next;
      }
      expect(Math.abs(gaps.length / 100_000 - 1)).toBeLessThan(0.01);
      const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      const sd = Math.sqrt(gaps.reduce((a, g) => a + (g - mean) ** 2, 0) / gaps.length);
      expect(Math.abs(sd / mean - 1)).toBeLessThan(0.02);
    }
  });

  it('zero rate produces no arrivals', () => {
    const p = new ArrivalProcess(
      { kind: 'constant', rps: 0 },
      new RngFactory('z').stream('a'),
      10_000,
    );
    expect(p.next(0)).toBe(Infinity);
  });
});

/** ∫ rate dt over [0, T] in requests (rate in rps, t in ms), by the midpoint rule. */
function expectedCount(shape: TrafficShape, durationMs: number): number {
  const dt = 1;
  let sum = 0;
  for (let t = dt / 2; t < durationMs; t += dt) sum += rateAt(shape, t) * dt;
  return sum / 1000;
}

function count(shape: TrafficShape, durationMs: number, seed: string): number {
  const p = new ArrivalProcess(shape, new RngFactory(seed).stream('traffic.arrivals'), durationMs);
  let n = 0;
  for (let t = p.next(0); t !== Infinity; t = p.next(t)) n++;
  return n;
}

describe('traffic shapes: arrival counts match the integral of the rate (±2%)', () => {
  const shapes: [string, TrafficShape][] = [
    ['ramp', { kind: 'ramp', fromRps: 100, toRps: 2000, startMs: 10_000, endMs: 50_000 }],
    [
      'spike',
      { kind: 'spike', baseRps: 300, peakRps: 3000, startMs: 15_000, rampMs: 5000, holdMs: 10_000 },
    ],
    [
      'steps',
      {
        kind: 'steps',
        steps: [
          { atMs: 0, rps: 200 },
          { atMs: 20_000, rps: 1500 },
          { atMs: 40_000, rps: 600 },
        ],
      },
    ],
    ['diurnal', { kind: 'diurnal', minRps: 100, maxRps: 1500, periodMs: 30_000 }],
  ];
  for (const [name, shape] of shapes) {
    it(name, () => {
      const expected = expectedCount(shape, 60_000);
      let total = 0;
      for (const seed of ['s1', 's2', 's3', 's4', 's5']) total += count(shape, 60_000, seed);
      expect(Math.abs(total / 5 / expected - 1)).toBeLessThan(0.02);
    });
  }

  it('the rate follows the shape over time (ramp, 10 s windows)', () => {
    const shape: TrafficShape = {
      kind: 'ramp',
      fromRps: 0,
      toRps: 3000,
      startMs: 0,
      endMs: 60_000,
    };
    const p = new ArrivalProcess(shape, new RngFactory('w').stream('traffic.arrivals'), 60_000);
    const windows = new Array<number>(6).fill(0);
    for (let t = p.next(0); t !== Infinity; t = p.next(t)) windows[Math.floor(t / 10_000)]!++;
    windows.forEach((n, i) => {
      const expected = (rateAt(shape, i * 10_000 + 5000) * 10_000) / 1000;
      expect(Math.abs(n / expected - 1)).toBeLessThan(0.06);
    });
  });
});
