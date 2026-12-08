/** Integrates the hourly cost rate over post-warmup time (rate changes only at events). */
export class CostTracker {
  /** Current $/hour. */
  rate = 0;
  private last = 0;
  private pArea = 0;

  /** Changes the rate at sim time `now`. */
  set(now: number, warmup: number, rate: number): void {
    this.pArea += this.pending(now, warmup);
    this.last = now;
    this.rate = rate;
  }

  /** Time-average $/hour over [warmup, now]. Does not mutate. */
  average(now: number, warmup: number): number {
    const span = now - warmup;
    if (span <= 0) return this.rate;
    return (this.pArea + this.pending(now, warmup)) / span;
  }

  private pending(now: number, warmup: number): number {
    if (now <= warmup) return 0;
    return this.rate * (now - Math.max(this.last, warmup));
  }
}
