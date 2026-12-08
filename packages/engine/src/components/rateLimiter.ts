// Rate limiter: token bucket refilled lazily, checked at SERVICE_DONE.
import type { RateLimiterConfig } from '@brownout/shared';
import { CS_WAITING } from '../core/callPool';
import { ST_RATE_LIMITED } from '../core/constants';
import { sendChild } from '../model/calls';
import { finishCall } from '../model/station';
import type { NodeRt, SimState } from '../model/state';

export class RlState {
  readonly ratePerMs: number;
  readonly burst: number;
  tokens: number;
  last = 0;

  constructor(cfg: RateLimiterConfig) {
    this.ratePerMs = cfg.ratePerSec / 1000;
    this.burst = cfg.burst;
    this.tokens = cfg.burst;
  }

  /** Tokens available at `now`, without refilling (frame extraA). */
  peek(now: number): number {
    return Math.min(this.burst, this.tokens + (now - this.last) * this.ratePerMs);
  }
}

export function rlStep(sim: SimState, slot: number, node: NodeRt): void {
  const rl = node.rl!;
  rl.tokens = rl.peek(sim.now);
  rl.last = sim.now;
  if (rl.tokens < 1) {
    finishCall(sim, slot, ST_RATE_LIMITED);
    return;
  }
  rl.tokens -= 1;
  sim.calls.state[slot] = CS_WAITING;
  sendChild(sim, slot, node.outEdges[0]!, 0);
}
