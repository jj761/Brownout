// Traffic rate functions shared by the engine (arrival thinning) and the editor
// (scenario sparkline). Amendment A22. Rates are in requests per second; t in ms.

/**
 * Structural type of a traffic shape. Kept separate from the zod schema so this module
 * has no import cycle with scenario.ts; `TrafficShape` is assignable to it.
 */
export type TrafficShapeLike =
  | { kind: 'constant'; rps: number }
  | { kind: 'ramp'; fromRps: number; toRps: number; startMs: number; endMs: number }
  | {
      kind: 'spike';
      baseRps: number;
      peakRps: number;
      startMs: number;
      rampMs: number;
      holdMs: number;
    }
  | { kind: 'steps'; steps: readonly { atMs: number; rps: number }[] }
  | { kind: 'diurnal'; minRps: number; maxRps: number; periodMs: number };

/** Instantaneous request rate (rps) at time `t` ms. */
export function rateAt(shape: TrafficShapeLike, t: number): number {
  switch (shape.kind) {
    case 'constant':
      return shape.rps;
    case 'ramp': {
      if (t <= shape.startMs) return shape.fromRps;
      if (t >= shape.endMs) return shape.toRps;
      const f = (t - shape.startMs) / (shape.endMs - shape.startMs);
      return shape.fromRps + (shape.toRps - shape.fromRps) * f;
    }
    case 'spike': {
      const { baseRps, peakRps, startMs, rampMs, holdMs } = shape;
      const upEnd = startMs + rampMs;
      const holdEnd = upEnd + holdMs;
      const downEnd = holdEnd + rampMs;
      if (t < startMs || t >= downEnd) return baseRps;
      if (t < upEnd) return baseRps + (peakRps - baseRps) * ((t - startMs) / rampMs);
      if (t < holdEnd) return peakRps;
      return peakRps + (baseRps - peakRps) * ((t - holdEnd) / rampMs);
    }
    case 'steps': {
      let rate = 0;
      for (const step of shape.steps) {
        if (step.atMs <= t) rate = step.rps;
        else break;
      }
      return rate;
    }
    case 'diurnal': {
      const { minRps, maxRps, periodMs } = shape;
      return minRps + ((maxRps - minRps) * (1 - Math.cos((2 * Math.PI * t) / periodMs))) / 2;
    }
  }
}

/** Upper bound of `rateAt` over all t ≥ 0 (exact for every shape). Used for thinning. */
export function maxRate(shape: TrafficShapeLike): number {
  switch (shape.kind) {
    case 'constant':
      return shape.rps;
    case 'ramp':
      return Math.max(shape.fromRps, shape.toRps);
    case 'spike':
      return Math.max(shape.baseRps, shape.peakRps);
    case 'steps':
      return shape.steps.reduce((m, s) => Math.max(m, s.rps), 0);
    case 'diurnal':
      return Math.max(shape.minRps, shape.maxRps);
  }
}
