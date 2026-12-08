// Load balancer: a fast async pass-through that picks one target replica
// across all its outgoing edges, and health-checks those replicas.
import type { LoadBalancerConfig } from '@brownout/shared';
import { CS_WAITING } from '../core/callPool';
import {
  EV_HEALTH_CHECK,
  R_DOWN,
  R_DRAINING,
  R_PROVISIONING,
  R_REMOVED,
  ST_UNAVAILABLE,
} from '../core/constants';
import type { Stream } from '../core/rng';
import { log } from '../metrics/observe';
import { issueCall } from '../model/calls';
import { finishCall, schedule } from '../model/station';
import type { NodeRt, SimState } from '../model/state';

export const LB_ROUND_ROBIN = 0;
export const LB_RANDOM = 1;
export const LB_LEAST_OUTSTANDING = 2;
export const LB_P2C = 3;
const STRATEGIES = {
  round_robin: LB_ROUND_ROBIN,
  random: LB_RANDOM,
  least_outstanding: LB_LEAST_OUTSTANDING,
  p2c: LB_P2C,
};

export class LbState {
  readonly strategy: number;
  readonly interval: number;
  readonly unhealthyThreshold: number;
  readonly healthyThreshold: number;
  cursor = 0;

  // Flattened (edge, global replica id) targets, rebuilt when the topology changes.
  version = -1;
  count = 0;
  tEdge = new Int32Array(8);
  tRep = new Int32Array(8);
  cand = new Int32Array(8);

  // Indexed by global replica id.
  outstanding = new Int32Array(0);
  healthy = new Uint8Array(0);
  failStreak = new Int32Array(0);
  passStreak = new Int32Array(0);
  /** Was the replica in the target list at the last rebuild? */
  listed = new Uint8Array(0);

  constructor(
    cfg: LoadBalancerConfig,
    readonly routeStream: Stream,
  ) {
    this.strategy = STRATEGIES[cfg.strategy];
    this.interval = cfg.healthCheck.intervalMs;
    this.unhealthyThreshold = cfg.healthCheck.unhealthyThreshold;
    this.healthyThreshold = cfg.healthCheck.healthyThreshold;
  }
}

function routable(state: number): boolean {
  return state !== R_PROVISIONING && state !== R_DRAINING && state !== R_REMOVED;
}

function growTo<T extends Int32Array | Uint8Array>(a: T, n: number): T {
  if (a.length >= n) return a;
  const b = new (a.constructor as new (n: number) => T)(Math.max(n, a.length * 2));
  b.set(a);
  return b;
}

/** Rebuilds the target list if replicas were added, removed or changed routability. */
function ensureTargets(sim: SimState, node: NodeRt, lb: LbState): void {
  if (lb.version === sim.topologyVersion) return;
  lb.version = sim.topologyVersion;
  const n = sim.replicas.length;
  lb.outstanding = growTo(lb.outstanding, n);
  lb.healthy = growTo(lb.healthy, n);
  lb.failStreak = growTo(lb.failStreak, n);
  lb.passStreak = growTo(lb.passStreak, n);
  const wasListed = lb.listed;
  lb.listed = new Uint8Array(Math.max(n, wasListed.length));
  let count = 0;
  for (const ei of node.outEdges) {
    for (const r of sim.nodes[sim.edges[ei]!.target]!.replicas) {
      if (!routable(r.state)) continue;
      if (count === lb.tEdge.length) {
        lb.tEdge = growTo(lb.tEdge, count * 2);
        lb.tRep = growTo(lb.tRep, count * 2);
        lb.cand = growTo(lb.cand, count * 2);
      }
      lb.tEdge[count] = ei;
      lb.tRep[count] = r.id;
      count++;
      if (wasListed[r.id] !== 1) {
        // New (or newly ready) replicas start healthy (amendment A8).
        lb.healthy[r.id] = 1;
        lb.failStreak[r.id] = 0;
        lb.passStreak[r.id] = 0;
      }
      lb.listed[r.id] = 1;
    }
  }
  lb.count = count;
}

/** Picks a healthy target (index into the flattened list), or -1 if there is none. */
export function lbPick(sim: SimState, node: NodeRt): number {
  const lb = node.lb!;
  ensureTargets(sim, node, lb);
  const n = lb.count;
  const rep = lb.tRep;
  const healthy = lb.healthy;
  switch (lb.strategy) {
    case LB_ROUND_ROBIN: {
      for (let i = 0; i < n; i++) {
        const k = lb.cursor % n;
        lb.cursor = (lb.cursor + 1) % n;
        if (healthy[rep[k]!]) return k;
      }
      return -1;
    }
    case LB_LEAST_OUTSTANDING: {
      let best = -1;
      let bestOut = Infinity;
      for (let k = 0; k < n; k++) {
        if (!healthy[rep[k]!]) continue;
        const o = lb.outstanding[rep[k]!]!;
        if (o < bestOut) {
          best = k;
          bestOut = o;
        }
      }
      return best;
    }
    default: {
      // random and p2c draw from the healthy candidates.
      const cand = lb.cand;
      let m = 0;
      for (let k = 0; k < n; k++) if (healthy[rep[k]!]) cand[m++] = k;
      if (m === 0) return -1;
      const s = lb.routeStream;
      const i = Math.floor(s.next() * m);
      if (lb.strategy === LB_RANDOM || m === 1) return cand[i]!;
      let j = Math.floor(s.next() * (m - 1));
      if (j >= i) j++;
      const a = cand[i]!;
      const b = cand[j]!;
      return lb.outstanding[rep[b]!]! < lb.outstanding[rep[a]!]! ? b : a;
    }
  }
}

/** Sends the parent's call to target `k` of the flattened list. */
export function lbSendTo(
  sim: SimState,
  node: NodeRt,
  parent: number,
  k: number,
  attempt: number,
): void {
  const c = sim.calls;
  const lb = node.lb!;
  const rep = lb.tRep[k]!;
  lb.outstanding[rep]!++;
  issueCall(
    sim,
    parent,
    c.gen[parent]!,
    0,
    lb.tEdge[k]!,
    c.kind[parent]!,
    c.key[parent]!,
    c.rootId[parent]!,
    c.rootSentAt[parent]!,
    attempt,
    c.deadline[parent]!,
    rep,
  );
}

/** SERVICE_DONE at the load balancer. */
export function lbStep(sim: SimState, slot: number, node: NodeRt): void {
  const k = lbPick(sim, node);
  if (k < 0) {
    finishCall(sim, slot, ST_UNAVAILABLE);
    return;
  }
  sim.calls.state[slot] = CS_WAITING;
  lbSendTo(sim, node, slot, k, 1);
}

/** HEALTH_CHECK k: probe every target instantly; DOWN or HUNG fails, SLOW passes. */
export function onHealthCheck(sim: SimState, nodeIndex: number, k: number): void {
  const node = sim.nodes[nodeIndex]!;
  const lb = node.lb!;
  ensureTargets(sim, node, lb);
  for (let i = 0; i < lb.count; i++) {
    const id = lb.tRep[i]!;
    const r = sim.replicas[id]!;
    const target = sim.nodes[r.node]!;
    const label = `${target.name} replica ${r.index}`;
    if (r.state !== R_DOWN && !r.hung) {
      lb.failStreak[id] = 0;
      const pass = ++lb.passStreak[id]!;
      if (!lb.healthy[id] && pass >= lb.healthyThreshold) {
        lb.healthy[id] = 1;
        log(sim, 'info', 'LB_MARK_HEALTHY', `${node.name} marked ${label} healthy`, node.id);
      }
    } else {
      lb.passStreak[id] = 0;
      const fail = ++lb.failStreak[id]!;
      if (lb.healthy[id] && fail >= lb.unhealthyThreshold) {
        lb.healthy[id] = 0;
        log(sim, 'warn', 'LB_MARK_UNHEALTHY', `${node.name} marked ${label} unhealthy`, node.id);
      }
    }
  }
  schedule(sim, (k + 1) * lb.interval, EV_HEALTH_CHECK, nodeIndex, k + 1, 0);
}

/**
 * Healthy routable targets (frame extraA). Read-only: it must not rebuild the target
 * list, or collecting frames could change when replicas are reset to healthy.
 */
export function lbHealthyCount(sim: SimState, node: NodeRt): number {
  const lb = node.lb!;
  let n = 0;
  for (const ei of node.outEdges) {
    for (const r of sim.nodes[sim.edges[ei]!.target]!.replicas) {
      if (!routable(r.state)) continue;
      // A replica not listed at the last rebuild will start healthy at the next one.
      if (lb.listed[r.id] !== 1 || lb.healthy[r.id] === 1) n++;
    }
  }
  return n;
}
