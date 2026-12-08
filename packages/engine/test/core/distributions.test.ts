import { describe, expect, it } from 'vitest';
import { ZipfSampler, compileDist, lognormalParams, sample } from '../../src/core/distributions';
import { RngFactory } from '../../src/core/rng';

const N = 1_000_000;

function draw(dist: Parameters<typeof compileDist>[0], seed = 'd'): Float64Array {
  const d = compileDist(dist);
  const s = new RngFactory(seed).stream('x');
  const out = new Float64Array(N);
  for (let i = 0; i < N; i++) out[i] = sample(d, s);
  return out;
}

const mean = (a: Float64Array) => a.reduce((x, y) => x + y, 0) / a.length;
const quantile = (a: Float64Array, q: number) =>
  Float64Array.from(a).sort()[Math.floor(q * (a.length - 1))]!;

describe('distributions', () => {
  it('exponential: mean within 1%', () => {
    const a = draw({ kind: 'exponential', meanMs: 4 });
    expect(Math.abs(mean(a) / 4 - 1)).toBeLessThan(0.01);
  });

  it('deterministic: constant', () => {
    const d = compileDist({ kind: 'deterministic', valueMs: 2.5 });
    const s = new RngFactory('x').stream('x');
    expect(sample(d, s)).toBe(2.5);
  });

  it('lognormal: mean and p99 within 2%', () => {
    for (const [m, p99] of [
      [5, 25],
      [10, 40],
      [0.5, 2],
    ] as const) {
      const a = draw({ kind: 'lognormal', meanMs: m, p99Ms: p99 }, `ln${m}`);
      expect(Math.abs(mean(a) / m - 1)).toBeLessThan(0.02);
      expect(Math.abs(quantile(a, 0.99) / p99 - 1)).toBeLessThan(0.02);
    }
  });

  it('lognormal params reject impossible ratios', () => {
    expect(() => lognormalParams(1, 16)).toThrow();
    expect(lognormalParams(1, 14).sigma).toBeGreaterThan(0);
  });

  it('zipf: key frequencies match theory within 3% (top 10 keys)', () => {
    const n = 100_000;
    const z = new ZipfSampler(n, 0.99);
    const s = new RngFactory('z').stream('k');
    const counts = new Float64Array(10);
    let inRange = true;
    for (let i = 0; i < N; i++) {
      const k = z.sample(s);
      if (!(k >= 0 && k < n)) inRange = false;
      if (k < 10) counts[k]!++;
    }
    expect(inRange).toBe(true);
    let h = 0;
    for (let k = 1; k <= n; k++) h += 1 / Math.pow(k, 0.99);
    for (let k = 0; k < 10; k++) {
      const p = 1 / Math.pow(k + 1, 0.99) / h;
      expect(Math.abs(counts[k]! / N / p - 1)).toBeLessThan(0.03);
    }
    expect(z.cdfAt(n)).toBe(1);
  });

  it('zipf: the guide table returns exactly the key a full binary search would', () => {
    for (const [n, exponent] of [
      [1, 1],
      [7, 0.5],
      [1000, 1.2],
      [1_000_000, 0.99],
    ] as const) {
      const z = new ZipfSampler(n, exponent);
      const cdf = Array.from({ length: n }, (_, k) => z.cdfAt(k + 1));
      const full = (u: number) => {
        let lo = 0;
        let hi = n - 1;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (cdf[mid]! > u) hi = mid;
          else lo = mid + 1;
        }
        return lo;
      };
      // Random draws plus every CDF value and its neighbours (the boundary cases).
      const us: number[] = [0, 1 - 2 ** -53];
      const s = new RngFactory(`g${n}`).stream('k');
      for (let i = 0; i < 20_000; i++) us.push(s.next());
      for (let k = 0; k < Math.min(n, 5000); k++) {
        const c = cdf[k]!;
        us.push(c, c - 2 ** -53, Math.min(c + 2 ** -53, 1 - 2 ** -53));
      }
      for (const u of us) {
        if (!(u >= 0 && u < 1)) continue;
        expect(z.sample({ next: () => u } as never), `n=${n} u=${u}`).toBe(full(u));
      }
    }
  });

  it('zipf with exponent 0 is uniform', () => {
    const z = new ZipfSampler(10, 0);
    const s = new RngFactory('u').stream('k');
    const counts = new Float64Array(10);
    for (let i = 0; i < 100_000; i++) counts[z.sample(s)]!++;
    for (const c of counts) expect(Math.abs(c / 10_000 - 1)).toBeLessThan(0.05);
    expect(z.cdfAt(3)).toBeCloseTo(0.3);
  });
});
