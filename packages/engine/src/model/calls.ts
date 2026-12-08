// Issuing calls over edges and handling their outcomes at the caller:
// routing, partitions, timeouts, retries with backoff, and handing results to the parent.
import { CS_TRANSIT, CS_WAITING } from '../core/callPool';
import {
  BACKOFF_FIXED,
  BACKOFF_NONE,
  EV_RETRY_SEND,
  EV_TIMEOUT,
  JITTER_EQUAL,
  JITTER_FULL,
  PARENT_QUEUE,
  PARENT_ROOT,
  R_DRAINING,
  R_PROVISIONING,
  R_REMOVED,
  ST_OK,
  ST_TIMEOUT,
  ST_UNAVAILABLE,
  T_CACHE,
  T_CIRCUIT_BREAKER,
  T_SERVICE,
} from '../core/constants';
import { cacheChildDone } from '../components/cache';
import { cbChildDone } from '../components/circuitBreaker';
import { rootFinished } from '../components/client';
import { dbRoute } from '../components/database';
import { lbPick, lbSendTo } from '../components/loadBalancer';
import { mqDeliveryDone } from '../components/messageQueue';
import { serviceChildDone } from '../components/service';
import { traced, traceHop } from '../metrics/observe';
import { finishCall, schedule, scheduleCancellable, scheduleLane } from './station';
import type { RetryParams, SimState } from './state';

/**
 * Node router (no load balancer in front): round-robin over every deployed replica,
 * including crashed ones, since nobody is health-checking them (amendment A8).
 */
export function routeToReplica(sim: SimState, nodeIndex: number, kind: number): number {
  const node = sim.nodes[nodeIndex]!;
  if (node.db !== null) return dbRoute(node, kind);
  const reps = node.replicas;
  const n = reps.length;
  for (let i = 0; i < n; i++) {
    const r = reps[node.rr % n]!;
    node.rr = (node.rr + 1) % n;
    const st = r.state;
    if (st !== R_PROVISIONING && st !== R_DRAINING && st !== R_REMOVED) return r.id;
  }
  return reps[0]!.id;
}

/**
 * Sends a new call over `edgeIndex`. `replica` < 0 lets the callee's router choose
 * (load balancers pass the replica they picked). Returns the call's slot.
 */
export function issueCall(
  sim: SimState,
  parentSlot: number,
  parentGen: number,
  childIdx: number,
  edgeIndex: number,
  kind: number,
  key: number,
  rootId: number,
  rootSentAt: number,
  attempt: number,
  parentDeadline: number,
  replica: number,
): number {
  const c = sim.calls;
  const e = sim.edges[edgeIndex]!;
  const now = sim.now;
  const slot = c.alloc();
  const gen = c.gen[slot]!;

  c.state[slot] = CS_TRANSIT;
  c.rootId[slot] = rootId;
  c.parentSlot[slot] = parentSlot;
  c.parentGen[slot] = parentGen;
  c.childIdx[slot] = childIdx;
  c.callerNode[slot] = e.source;
  c.calleeNode[slot] = e.target;
  c.calleeReplica[slot] = replica >= 0 ? replica : routeToReplica(sim, e.target, kind);
  c.edge[slot] = edgeIndex;
  c.kind[slot] = kind;
  c.key[slot] = key;
  c.attempt[slot] = attempt;
  c.sentAt[slot] = now;
  c.arrivedAt[slot] = NaN;
  c.rootSentAt[slot] = rootSentAt;
  // The caller gives up at the call's deadline: its own timeout, or sooner when a
  // propagating caller passed down a tighter one (amendment A10). Never in the past.
  const own = now + e.timeout;
  const deadline = own < parentDeadline ? own : parentDeadline;
  c.deadline[slot] = deadline;
  const giveUp = deadline > now ? deadline : now;

  e.fCalls++;
  e.tCalls++;
  if (e.partitioned) {
    c.refs[slot] = 1; // caller only: it will time out (amendment A9)
    if (traced(sim, rootId)) traceHop(sim, rootId, edgeIndex, 0, now, giveUp, ST_TIMEOUT);
  } else {
    c.refs[slot] = 2; // caller + callee side
    scheduleLane(sim, e.laneArrival, now + e.latency, slot, gen, 0);
    if (traced(sim, rootId)) traceHop(sim, rootId, edgeIndex, 0, now, now + e.latency, ST_OK);
  }
  // Own timeouts are in time order per edge, so they go in a lane; tighter propagated
  // deadlines are not, so they go in the heap. Either way the timer is cancelled when
  // the response arrives (see onResponse), so stale timeouts never become events.
  // c.timer: heap record ≥ 0, lane entry k as −2 − k, or −1 for none.
  if (giveUp === own) {
    const k = scheduleLane(sim, e.laneTimeout, own, slot, gen, 0);
    c.timer[slot] = k >= 0 ? -2 - k : -1;
  } else {
    c.timer[slot] = scheduleCancellable(sim, giveUp, EV_TIMEOUT, slot, gen, 0);
  }
  return slot;
}

/** Sends child `childIdx` of a waiting parent over `edgeIndex` (router picks the replica). */
export function sendChild(
  sim: SimState,
  parent: number,
  edgeIndex: number,
  childIdx: number,
): void {
  const c = sim.calls;
  const caller = sim.nodes[sim.edges[edgeIndex]!.source]!;
  issueCall(
    sim,
    parent,
    c.gen[parent]!,
    childIdx,
    edgeIndex,
    c.kind[parent]!,
    c.key[parent]!,
    c.rootId[parent]!,
    c.rootSentAt[parent]!,
    1,
    caller.propagates ? c.deadline[parent]! : Infinity,
    -1,
  );
}

/** The callee answers: send the response back over the edge (it inherits the callee ref). */
export function respond(sim: SimState, slot: number, status: number): void {
  const c = sim.calls;
  const e = sim.edges[c.edge[slot]!]!;
  if (e.partitioned) {
    c.release(slot); // dropped in transit (amendment A9); the caller will time out
    return;
  }
  const at = sim.now + e.latency;
  scheduleLane(sim, e.laneResponse, at, slot, c.gen[slot]!, status);
  const rootId = c.rootId[slot]!;
  if (traced(sim, rootId)) traceHop(sim, rootId, e.index, 1, sim.now, at, status);
}

/** RESPONSE arrives at the caller. The event holds a ref, so the record is live. */
export function onResponse(sim: SimState, slot: number, status: number): void {
  const c = sim.calls;
  if (sim.partitions > 0 && sim.edges[c.edge[slot]!]!.partitioned) {
    c.release(slot); // a partition started while the response was in flight
    return;
  }
  if (c.callerDone[slot]) {
    sim.lateResponses++; // the caller already timed out: wasted downstream work
    c.release(slot);
    return;
  }
  c.callerDone[slot] = 1;
  // The timeout has not fired (callerDone was 0), so it is still pending: cancel it.
  const timer = c.timer[slot]!;
  if (timer >= 0) sim.q.cancel(timer);
  else if (timer <= -2) sim.q.cancelLane(sim.edges[c.edge[slot]!]!.laneTimeout, -2 - timer);
  onCallOutcome(sim, slot, status);
  c.release(slot); // response ref
  c.release(slot); // caller ref
}

/** TIMEOUT fires at the caller (ignored if the call already got its outcome). */
export function onTimeout(sim: SimState, slot: number, gen: number): void {
  const c = sim.calls;
  if (!c.isLive(slot, gen) || c.callerDone[slot]) return;
  c.callerDone[slot] = 1;
  onCallOutcome(sim, slot, ST_TIMEOUT);
  c.release(slot); // caller ref
}

/**
 * Backoff before retrying after failed attempt number `attempt` (1-based):
 * none = 0, fixed = base, exponential = min(max, base·2^(attempt−1)); then jitter
 * full = U(0, d) or equal = d/2 + U(0, d/2). Draws from `stream` only when jittering.
 */
export function retryDelay(p: RetryParams, attempt: number, stream: { next(): number }): number {
  let d: number;
  if (p.backoff === BACKOFF_NONE) d = 0;
  else if (p.backoff === BACKOFF_FIXED) d = p.baseMs;
  else d = Math.min(p.maxMs, p.baseMs * 2 ** (attempt - 1));
  if (d > 0) {
    if (p.jitter === JITTER_FULL) d = stream.next() * d;
    else if (p.jitter === JITTER_EQUAL) d = d / 2 + (stream.next() * d) / 2;
  }
  return d;
}

/** Is the call's parent still waiting for it? (Roots and queue deliveries always are.) */
function parentWaiting(sim: SimState, slot: number): boolean {
  const c = sim.calls;
  const p = c.parentSlot[slot]!;
  return p < 0 || (c.isLive(p, c.parentGen[slot]!) && c.state[p] === CS_WAITING);
}

/** Final outcome of one attempt, at the caller: retry it or hand it to the parent. */
function onCallOutcome(sim: SimState, slot: number, status: number): void {
  const c = sim.calls;
  const e = sim.edges[c.edge[slot]!]!;
  const caller = sim.nodes[e.source]!;
  if (caller.lb !== null) caller.lb.outstanding[c.calleeReplica[slot]!]!--;
  if (status !== ST_OK) {
    e.fFailures++;
    e.tFailures++;
    const attempt = c.attempt[slot]!;
    if (
      attempt < e.maxAttempts &&
      (e.retryMask & (1 << status)) !== 0 &&
      parentWaiting(sim, slot)
    ) {
      const delay = retryDelay(e, attempt, e.retryStream);
      const p = c.parentSlot[slot]!;
      // Amendment A10: a propagating caller does not retry past its own deadline.
      if (!(caller.propagates && p >= 0 && sim.now + delay > c.deadline[p]!)) {
        c.refs[slot]!++; // held by the RETRY_SEND event
        schedule(sim, sim.now + delay, EV_RETRY_SEND, slot, c.gen[slot]!, 0);
        return;
      }
    }
  }
  deliver(sim, slot, status);
}

/** RETRY_SEND: resend a failed attempt as a new call record with attempt + 1. */
export function onRetrySend(sim: SimState, slot: number, gen: number): void {
  const c = sim.calls;
  if (!c.isLive(slot, gen)) return;
  if (!parentWaiting(sim, slot)) {
    c.release(slot); // the parent was aborted meanwhile
    return;
  }
  const e = sim.edges[c.edge[slot]!]!;
  e.fRetries++;
  e.tRetries++;
  sim.retriesTotal++;
  const p = c.parentSlot[slot]!;
  const attempt = c.attempt[slot]! + 1;
  const caller = sim.nodes[e.source]!;
  if (caller.lb !== null) {
    // A load balancer picks a target again (possibly a different one).
    const k = lbPick(sim, caller);
    if (k < 0) deliver(sim, slot, ST_UNAVAILABLE);
    else lbSendTo(sim, caller, p, k, attempt);
  } else {
    issueCall(
      sim,
      p,
      c.parentGen[slot]!,
      c.childIdx[slot]!,
      c.edge[slot]!,
      c.kind[slot]!,
      c.key[slot]!,
      c.rootId[slot]!,
      c.rootSentAt[slot]!,
      attempt,
      p >= 0 && caller.propagates ? c.deadline[p]! : Infinity,
      -1,
    );
  }
  c.release(slot); // RETRY_SEND ref
}

/** Hands the final status of a logical child (after retries) to whoever is waiting. */
function deliver(sim: SimState, slot: number, status: number): void {
  const c = sim.calls;
  const p = c.parentSlot[slot]!;
  if (p === PARENT_ROOT) rootFinished(sim, slot, status);
  else if (p === PARENT_QUEUE) mqDeliveryDone(sim, slot, status);
  else if (c.isLive(p, c.parentGen[slot]!) && c.state[p] === CS_WAITING) {
    // Otherwise the parent was aborted by a crash and nobody is waiting any more.
    const node = sim.nodes[c.calleeNode[p]!]!;
    switch (node.type) {
      case T_SERVICE:
        serviceChildDone(sim, p, status, node);
        break;
      case T_CACHE:
        cacheChildDone(sim, p, status, node);
        break;
      case T_CIRCUIT_BREAKER:
        cbChildDone(sim, p, status, node);
        break;
      default: // load balancer, rate limiter: pass the status through
        finishCall(sim, p, status);
    }
  }
}
