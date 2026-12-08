// DDSketch-style log-bucketed histogram with relative accuracy α = 0.01.
// Values (ms) are clamped to [0.001, 600000]; the bucket count follows from α (amendment A14).

export const SKETCH_ALPHA = 0.01;
const GAMMA = (1 + SKETCH_ALPHA) / (1 - SKETCH_ALPHA);
const LN_GAMMA = Math.log(GAMMA);
const MIN_V = 0.001;
const MAX_V = 600_000;
const OFFSET = -Math.ceil(Math.log(MIN_V) / LN_GAMMA);
export const SKETCH_BUCKETS = Math.ceil(Math.log(MAX_V) / LN_GAMMA) + OFFSET + 1;

function bucketOf(v: number): number {
  const c = v < MIN_V ? MIN_V : v > MAX_V ? MAX_V : v;
  return Math.ceil(Math.log(c) / LN_GAMMA) + OFFSET;
}

/** Representative value of a bucket: within α of every value that maps to it. */
function bucketValue(i: number): number {
  return (2 * Math.pow(GAMMA, i - OFFSET)) / (GAMMA + 1);
}

export class Sketch {
  private readonly counts = new Uint32Array(SKETCH_BUCKETS);
  count = 0;
  sum = 0;
  min = Infinity;
  max = -Infinity;
  /** Range of buckets touched since the last reset (keeps reset and scans cheap). */
  private lo = SKETCH_BUCKETS;
  private hi = -1;

  add(v: number): void {
    const i = bucketOf(v);
    this.counts[i]!++;
    if (i < this.lo) this.lo = i;
    if (i > this.hi) this.hi = i;
    this.count++;
    this.sum += v;
    if (v < this.min) this.min = v;
    if (v > this.max) this.max = v;
  }

  /** Quantile q ∈ [0, 1] by rank q·(n−1); NaN when empty. Relative error ≤ α. */
  quantile(q: number): number {
    if (this.count === 0) return NaN;
    if (q <= 0) return this.min;
    if (q >= 1) return this.max;
    const rank = q * (this.count - 1);
    let cum = 0;
    for (let i = this.lo; i <= this.hi; i++) {
      cum += this.counts[i]!;
      if (cum > rank) {
        const v = bucketValue(i);
        return v < this.min ? this.min : v > this.max ? this.max : v;
      }
    }
    return this.max;
  }

  mean(): number {
    return this.count === 0 ? NaN : this.sum / this.count;
  }

  merge(other: Sketch): void {
    if (other.count === 0) return;
    for (let i = other.lo; i <= other.hi; i++) this.counts[i]! += other.counts[i]!;
    if (other.lo < this.lo) this.lo = other.lo;
    if (other.hi > this.hi) this.hi = other.hi;
    this.count += other.count;
    this.sum += other.sum;
    if (other.min < this.min) this.min = other.min;
    if (other.max > this.max) this.max = other.max;
  }

  reset(): void {
    if (this.hi >= this.lo) this.counts.fill(0, this.lo, this.hi + 1);
    this.lo = SKETCH_BUCKETS;
    this.hi = -1;
    this.count = 0;
    this.sum = 0;
    this.min = Infinity;
    this.max = -Infinity;
  }
}
