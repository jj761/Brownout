import type { Dist } from '@brownout/shared';
import type { Stream } from './rng';

export const DIST_EXPONENTIAL = 0;
export const DIST_DETERMINISTIC = 1;
export const DIST_LOGNORMAL = 2;

/** Standard normal quantile at 0.99. */
export const Z99 = 2.326348;

/**
 * A distribution compiled to plain numbers so sampling is one switch, no closures.
 * exponential: p1 = mean · deterministic: p1 = value · lognormal: p1 = μ, p2 = σ.
 */
export interface CompiledDist {
  kind: number;
  p1: number;
  p2: number;
  /** Mean in ms (for reporting). */
  mean: number;
}

/** Lognormal (μ, σ) from mean and p99: σ = z − √(z² − 2r), r = ln(p99/mean). */
export function lognormalParams(meanMs: number, p99Ms: number): { mu: number; sigma: number } {
  const r = Math.log(p99Ms / meanMs);
  const disc = Z99 * Z99 - 2 * r;
  if (!(disc >= 0)) throw new Error(`lognormal p99/mean ratio too large: ${p99Ms / meanMs}`);
  const sigma = Z99 - Math.sqrt(disc);
  return { mu: Math.log(meanMs) - (sigma * sigma) / 2, sigma };
}

export function compileDist(d: Dist): CompiledDist {
  switch (d.kind) {
    case 'exponential':
      return { kind: DIST_EXPONENTIAL, p1: d.meanMs, p2: 0, mean: d.meanMs };
    case 'deterministic':
      return { kind: DIST_DETERMINISTIC, p1: d.valueMs, p2: 0, mean: d.valueMs };
    case 'lognormal': {
      const { mu, sigma } = lognormalParams(d.meanMs, d.p99Ms);
      return { kind: DIST_LOGNORMAL, p1: mu, p2: sigma, mean: d.meanMs };
    }
  }
}

/** Standard normal via Box–Muller, using two fresh draws (no cached spare). */
export function sampleNormal(s: Stream): number {
  const u1 = s.nextOpen();
  const u2 = s.next();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

export function sample(d: CompiledDist, s: Stream): number {
  switch (d.kind) {
    case DIST_EXPONENTIAL:
      return -d.p1 * Math.log(s.nextOpen());
    case DIST_DETERMINISTIC:
      return d.p1;
    default:
      return Math.exp(d.p1 + d.p2 * sampleNormal(s));
  }
}

/** Exponential sample with the given rate (per ms). */
export function sampleExp(rate: number, s: Stream): number {
  return -Math.log(s.nextOpen()) / rate;
}

/**
 * Zipf over keys 0..n-1 with P(k) ∝ 1/(k+1)^s, so key 0 is the hottest.
 * Precomputed CDF + binary search; s = 0 is uniform.
 */
/** Guide-table buckets for Zipf sampling (a power of two, so u·G is exact). */
const ZIPF_GUIDE = 1 << 16;

export class ZipfSampler {
  private readonly cdf: Float64Array | null;
  /**
   * guide[j] = smallest k with cdf[k] > j/G. A sample u in [j/G, (j+1)/G) lies between
   * guide[j] and guide[j+1], so the binary search returns exactly the same key as a
   * search over the whole CDF, in a short range (Chen and Asau's guide table).
   */
  private readonly guide: Int32Array | null;

  constructor(
    readonly n: number,
    readonly exponent: number,
  ) {
    if (exponent === 0) {
      this.cdf = null;
      this.guide = null;
      return;
    }
    const cdf = new Float64Array(n);
    let sum = 0;
    for (let k = 0; k < n; k++) {
      sum += 1 / Math.pow(k + 1, exponent);
      cdf[k] = sum;
    }
    for (let k = 0; k < n; k++) cdf[k] = cdf[k]! / sum;
    cdf[n - 1] = 1;
    this.cdf = cdf;
    const guide = new Int32Array(ZIPF_GUIDE + 1);
    let k = 0;
    for (let j = 0; j <= ZIPF_GUIDE; j++) {
      const x = j / ZIPF_GUIDE;
      while (k < n - 1 && cdf[k]! <= x) k++;
      guide[j] = k;
    }
    this.guide = guide;
  }

  /** Probability that a sample is < k, i.e. the share of traffic hitting the k hottest keys. */
  cdfAt(k: number): number {
    if (k <= 0) return 0;
    if (k >= this.n) return 1;
    return this.cdf ? this.cdf[k - 1]! : k / this.n;
  }

  sample(s: Stream): number {
    const u = s.next();
    const cdf = this.cdf;
    if (cdf === null) return Math.floor(u * this.n);
    const j = Math.floor(u * ZIPF_GUIDE);
    let lo = this.guide![j]!;
    let hi = this.guide![j + 1]!;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (cdf[mid]! > u) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }
}
