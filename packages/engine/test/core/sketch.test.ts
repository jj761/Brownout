import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { RngFactory } from '../../src/core/rng';
import { SKETCH_BUCKETS, Sketch } from '../../src/metrics/sketch';

const exact = (sorted: number[], q: number) => sorted[Math.floor(q * (sorted.length - 1))]!;

describe('Sketch', () => {
  it('uses the α-derived bucket count (≈1,010)', () => {
    expect(SKETCH_BUCKETS).toBeGreaterThan(1000);
    expect(SKETCH_BUCKETS).toBeLessThan(1020);
  });

  it('quantiles are within 1% relative error of exact (property)', () => {
    fc.assert(
      fc.property(fc.string(), fc.integer({ min: 1, max: 3000 }), (seed, n) => {
        const s = new RngFactory(seed).stream('v');
        const sk = new Sketch();
        const vals: number[] = [];
        for (let i = 0; i < n; i++) {
          const v = Math.exp(Math.log(0.01) + s.next() * Math.log(1e7)); // 0.01 ms .. 100 s
          vals.push(v);
          sk.add(v);
        }
        vals.sort((a, b) => a - b);
        for (const q of [0.5, 0.9, 0.99, 0.999]) {
          const want = exact(vals, q);
          expect(Math.abs(sk.quantile(q) / want - 1)).toBeLessThanOrEqual(0.01 + 1e-12);
        }
        expect(sk.quantile(1)).toBe(vals[vals.length - 1]);
        expect(sk.count).toBe(n);
      }),
      { numRuns: 50 },
    );
  });

  it('merges and resets', () => {
    const a = new Sketch();
    const b = new Sketch();
    for (let i = 1; i <= 100; i++) (i % 2 ? a : b).add(i);
    a.merge(b);
    expect(a.count).toBe(100);
    expect(a.mean()).toBeCloseTo(50.5);
    expect(Math.abs(a.quantile(0.5) / 50 - 1)).toBeLessThan(0.02);
    a.reset();
    expect(a.count).toBe(0);
    expect(a.quantile(0.5)).toBeNaN();
    a.add(3);
    expect(a.quantile(0.5)).toBe(3);
  });
});
