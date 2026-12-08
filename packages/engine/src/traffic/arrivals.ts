import { maxRate, rateAt, type TrafficShape } from '@brownout/shared';
import type { Stream } from '../core/rng';

/**
 * Non-homogeneous Poisson arrivals by thinning (Lewis–Shedler).
 * Candidates arrive at the peak rate λmax and are accepted with probability λ(t)/λmax.
 * Only the next arrival is ever scheduled. Rates are converted from rps to per-ms.
 */
export class ArrivalProcess {
  private readonly lambdaMax: number;

  constructor(
    private readonly shape: TrafficShape,
    private readonly stream: Stream,
    private readonly durationMs: number,
  ) {
    this.lambdaMax = maxRate(shape) / 1000;
  }

  /** Time of the next root after `from`, or Infinity if none before the run ends. */
  next(from: number): number {
    const lmax = this.lambdaMax;
    if (!(lmax > 0)) return Infinity;
    let t = from;
    for (;;) {
      t += -Math.log(this.stream.nextOpen()) / lmax;
      if (t >= this.durationMs) return Infinity;
      if (this.stream.next() * lmax < rateAt(this.shape, t) / 1000) return t;
    }
  }
}
