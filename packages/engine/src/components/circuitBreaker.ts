// Circuit breaker: CLOSED → OPEN on a failure burst, OPEN → HALF_OPEN
// after openMs (lazily, on the next call), HALF_OPEN → CLOSED after successful trials.
import type { CircuitBreakerConfig } from '@brownout/shared';
import { CS_WAITING } from '../core/callPool';
import { ST_CIRCUIT_OPEN, ST_OK } from '../core/constants';
import { log } from '../metrics/observe';
import { sendChild } from '../model/calls';
import { finishCall } from '../model/station';
import type { NodeRt, SimState } from '../model/state';

export const CB_CLOSED = 0;
export const CB_OPEN = 1;
export const CB_HALF_OPEN = 2;
const BUCKETS = 10;

export class CbState {
  state = CB_CLOSED;
  openedAt = 0;
  /** Bumped on every transition; trial calls carry the HALF_OPEN episode they belong to. */
  episode = 0;
  trialsIssued = 0;
  trialsOk = 0;

  // Rolling window: BUCKETS buckets of windowMs / BUCKETS, keyed by bucket epoch.
  readonly bucketMs: number;
  readonly calls = new Float64Array(BUCKETS);
  readonly fails = new Float64Array(BUCKETS);
  readonly epochs = new Float64Array(BUCKETS).fill(-1);

  readonly threshold: number;
  readonly minimumCalls: number;
  readonly openMs: number;
  readonly halfOpenCalls: number;

  constructor(cfg: CircuitBreakerConfig) {
    this.bucketMs = cfg.windowMs / BUCKETS;
    this.threshold = cfg.failureRateThreshold;
    this.minimumCalls = cfg.minimumCalls;
    this.openMs = cfg.openMs;
    this.halfOpenCalls = cfg.halfOpenCalls;
  }

  record(now: number, failed: boolean): void {
    const e = Math.floor(now / this.bucketMs);
    const i = e % BUCKETS;
    if (this.epochs[i] !== e) {
      this.epochs[i] = e;
      this.calls[i] = 0;
      this.fails[i] = 0;
    }
    this.calls[i]!++;
    if (failed) this.fails[i]!++;
  }

  // Result of window() (no allocation on the hot path).
  wCalls = 0;
  wFails = 0;

  /** Sums the window ending at now into wCalls / wFails. */
  window(now: number): void {
    const e = Math.floor(now / this.bucketMs);
    let calls = 0;
    let fails = 0;
    for (let i = 0; i < BUCKETS; i++) {
      const ep = this.epochs[i]!;
      if (ep > e - BUCKETS && ep <= e) {
        calls += this.calls[i]!;
        fails += this.fails[i]!;
      }
    }
    this.wCalls = calls;
    this.wFails = fails;
  }

  resetWindow(): void {
    this.epochs.fill(-1);
  }

  /** Failure rate in the current window (frame extraB). */
  failureRate(now: number): number {
    this.window(now);
    return this.wCalls > 0 ? this.wFails / this.wCalls : 0;
  }
}

function open(sim: SimState, node: NodeRt, cb: CbState): void {
  cb.state = CB_OPEN;
  cb.openedAt = sim.now;
  cb.episode++;
  cb.resetWindow();
  log(sim, 'warn', 'CB_OPEN', `${node.name} opened`, node.id);
}

/** SERVICE_DONE at the breaker: forward, forward as a trial, or fail fast. */
export function cbStep(sim: SimState, slot: number, node: NodeRt): void {
  const c = sim.calls;
  const cb = node.cb!;
  if (cb.state === CB_OPEN) {
    if (sim.now < cb.openedAt + cb.openMs) {
      finishCall(sim, slot, ST_CIRCUIT_OPEN);
      return;
    }
    cb.state = CB_HALF_OPEN;
    cb.episode++;
    cb.trialsIssued = 0;
    cb.trialsOk = 0;
    log(sim, 'info', 'CB_HALF_OPEN', `${node.name} half-open: sending trial calls`, node.id);
  }
  if (cb.state === CB_HALF_OPEN) {
    if (cb.trialsIssued >= cb.halfOpenCalls) {
      finishCall(sim, slot, ST_CIRCUIT_OPEN);
      return;
    }
    cb.trialsIssued++;
    c.nextChild[slot] = cb.episode;
  } else {
    c.nextChild[slot] = 0;
  }
  c.state[slot] = CS_WAITING;
  sendChild(sim, slot, node.outEdges[0]!, 0);
}

/** The downstream answered. CIRCUIT_OPEN from further down is not a failure. */
export function cbChildDone(sim: SimState, parent: number, status: number, node: NodeRt): void {
  const cb = node.cb!;
  const failed = status !== ST_OK && status !== ST_CIRCUIT_OPEN;
  const trial = sim.calls.nextChild[parent]!;
  if (trial > 0) {
    if (cb.state === CB_HALF_OPEN && trial === cb.episode) {
      if (failed) open(sim, node, cb);
      else if (++cb.trialsOk >= cb.halfOpenCalls) {
        cb.state = CB_CLOSED;
        cb.episode++;
        cb.resetWindow();
        log(sim, 'info', 'CB_CLOSED', `${node.name} closed`, node.id);
      }
    }
  } else if (cb.state === CB_CLOSED) {
    cb.record(sim.now, failed);
    cb.window(sim.now);
    if (cb.wCalls >= cb.minimumCalls && cb.wFails / cb.wCalls >= cb.threshold) {
      open(sim, node, cb);
    }
  }
  finishCall(sim, parent, status);
}
