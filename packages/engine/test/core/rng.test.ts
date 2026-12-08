import { describe, expect, it } from 'vitest';
import { RngFactory, cyrb128 } from '../../src/core/rng';

describe('rng', () => {
  it('is reproducible: golden vector for seed "abc", stream "x"', () => {
    const s = new RngFactory('abc').stream('x');
    const got = Array.from({ length: 5 }, () => s.next());
    // Frozen on first implementation. Changing it changes every simulation result.
    expect(got).toEqual(GOLDEN);
  });

  it('hashes strings deterministically', () => {
    expect(cyrb128('abc')).toEqual(cyrb128('abc'));
    expect(cyrb128('abc')).not.toEqual(cyrb128('abd'));
  });

  it('gives different sequences per stream name and per seed', () => {
    const f = new RngFactory('seed');
    const a = f.stream('a').next();
    expect(f.stream('b').next()).not.toBe(a);
    expect(new RngFactory('seed2').stream('a').next()).not.toBe(a);
    expect(f.stream('a').next()).toBe(a);
  });

  it('has mean 1/2, variance 1/12 and passes chi-square on 100 bins', () => {
    const s = new RngFactory('stats').stream('u');
    const n = 1_000_000;
    const bins = new Array<number>(100).fill(0);
    let sum = 0;
    let sumSq = 0;
    let inRange = true;
    for (let i = 0; i < n; i++) {
      const u = s.next();
      if (!(u >= 0 && u < 1)) inRange = false;
      sum += u;
      sumSq += u * u;
      bins[Math.floor(u * 100)]!++;
    }
    expect(inRange).toBe(true);
    const mean = sum / n;
    expect(mean).toBeCloseTo(0.5, 2);
    expect(sumSq / n - mean * mean).toBeCloseTo(1 / 12, 3);
    const expected = n / 100;
    const chi2 = bins.reduce((acc, b) => acc + (b - expected) ** 2 / expected, 0);
    // 99 dof: the 99.9th percentile is ≈ 148.2.
    expect(chi2).toBeLessThan(148.2);
  });
});

const GOLDEN = [
  0.46486502047628164, 0.8445436998736113, 0.5272883214056492, 0.20941031072288752,
  0.4519471258390695,
];
