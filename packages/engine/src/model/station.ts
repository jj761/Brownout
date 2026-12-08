// Generic queueing station: arrival, queueing, service, finish, crash.
import { CS_ABORTED, CS_DONE, CS_IN_SERVICE, CS_QUEUED, KIND_WRITE } from '../core/callPool';
import {
  EV_SERVICE_DONE,
  R_DOWN,
  R_DRAINING,
  R_UP,
  ST_ERROR,
  ST_OK,
  ST_REJECTED,
  ST_TIMEOUT,
  ST_UNAVAILABLE,
  T_CACHE,
  T_CIRCUIT_BREAKER,
  T_LOAD_BALANCER,
  T_MESSAGE_QUEUE,
  T_RATE_LIMITER,
  T_SERVICE,
} from '../core/constants';
import { sample } from '../core/distributions';
import { maybeRemoveReplica } from '../components/autoscaling';
import { cacheStep } from '../components/cache';
import { cbStep } from '../components/circuitBreaker';
import { lbStep } from '../components/loadBalancer';
import { mqStep } from '../components/messageQueue';
import { rlStep } from '../components/rateLimiter';
import { serviceStep } from '../components/service';
import { respond } from './calls';
import type { NodeRt, Replica, SimState } from './state';

/** Schedules an event; events after the end of the run can never fire and are dropped. */
export function schedule(
  sim: SimState,
  t: number,
  type: number,
  a: number,
  b: number,
  c: number,
): void {
  if (t <= sim.duration) sim.q.push(t, type, a, b, c);
}

/** Like schedule, but returns a handle for q.cancel(), or −1 if the event was dropped. */
export function scheduleCancellable(
  sim: SimState,
  t: number,
  type: number,
  a: number,
  b: number,
  c: number,
): number {
  return t <= sim.duration ? sim.q.push(t, type, a, b, c) : -1;
}

/**
 * Like schedule, into one of an edge's lanes (pushes to a lane come in time order).
 * Returns the lane handle for q.cancelLane(), or −1 if the event was dropped.
 */
export function scheduleLane(
  sim: SimState,
  lane: number,
  t: number,
  a: number,
  b: number,
  c: number,
): number {
  return t <= sim.duration ? sim.q.pushLane(lane, t, a, b, c) : -1;
}

/**
 * Integrates the replica's time-weighted gauges up to now. Must run before any change
 * to busy, inFlight or the queue length.
 */
export function touch(sim: SimState, r: Replica): void {
  const now = sim.now;
  const dt = now - r.last;
  if (dt > 0) {
    const busy = r.busy;
    const sys = r.inFlight + r.queue.length;
    r.fBusy += busy * dt;
    r.fSys += sys * dt;
    r.aBusy += busy * dt;
    const w = sim.warmup;
    if (now > w) {
      const pdt = r.last >= w ? dt : now - w;
      r.pBusy += busy * pdt;
      r.pSys += sys * pdt;
    }
    r.last = now;
  }
}

function addResident(sim: SimState, r: Replica, slot: number): void {
  const c = sim.calls;
  c.resPrev[slot] = -1;
  c.resNext[slot] = r.resHead;
  if (r.resHead >= 0) c.resPrev[r.resHead] = slot;
  r.resHead = slot;
}

function removeResident(sim: SimState, r: Replica, slot: number): void {
  const c = sim.calls;
  const prev = c.resPrev[slot]!;
  const next = c.resNext[slot]!;
  if (prev >= 0) c.resNext[prev] = next;
  else r.resHead = next;
  if (next >= 0) c.resPrev[next] = prev;
  c.resPrev[slot] = -1;
  c.resNext[slot] = -1;
}

function hasCapacity(node: NodeRt, r: Replica): boolean {
  return r.busy < node.workers && (!node.isAsync || r.inFlight < node.maxInFlight);
}

/** Up, or draining (still serving what it has, but no longer routed to). */
function serving(r: Replica): boolean {
  return r.state === R_UP || r.state === R_DRAINING;
}

/** ARRIVAL of a call at its callee replica. */
export function onArrival(sim: SimState, slot: number): void {
  const c = sim.calls;
  if (sim.partitions > 0 && sim.edges[c.edge[slot]!]!.partitioned) {
    c.release(slot); // a partition started while the request was in flight (amendment A9)
    return;
  }
  const r = sim.replicas[c.calleeReplica[slot]!]!;
  const node = sim.nodes[r.node]!;
  const now = sim.now;
  const post = now >= sim.warmup;
  c.arrivedAt[slot] = now;
  r.arrivals++;
  node.fArrivals++;
  node.tArrivals++;
  if (post) node.pArrivals++;

  if (!serving(r)) {
    // Crashed, provisioning or removed: connection refused.
    countRejected(node, post);
    respond(sim, slot, ST_UNAVAILABLE);
    return;
  }
  if (r.queue.length === 0 && !r.hung && hasCapacity(node, r)) {
    if (post) node.pStartedNow++;
    addResident(sim, r, slot);
    startService(sim, slot, r, node);
  } else if (r.queue.length < node.queueCap) {
    if (post) node.pEnqueued++;
    touch(sim, r);
    addResident(sim, r, slot);
    c.state[slot] = CS_QUEUED;
    r.queue.push(slot);
    if (r.queue.length > node.peakQueue) node.peakQueue = r.queue.length;
  } else {
    countRejected(node, post);
    respond(sim, slot, ST_REJECTED);
  }
}

function countRejected(node: NodeRt, post: boolean): void {
  node.fRejected++;
  node.tRejected++;
  if (post) node.pRejected++;
}

/** Starts serving a resident call. The call must not be in the queue. */
function startService(sim: SimState, slot: number, r: Replica, node: NodeRt): void {
  const c = sim.calls;
  if (node.deadlineProp && sim.now > c.deadline[slot]!) {
    // Amendment A10: the caller has already given up; answer TIMEOUT without serving.
    sim.expiredDropped++;
    removeResident(sim, r, slot);
    node.fFailed++;
    node.tFailed++;
    c.state[slot] = CS_DONE;
    respond(sim, slot, ST_TIMEOUT);
    return;
  }
  touch(sim, r);
  r.busy++;
  r.inFlight++;
  c.state[slot] = CS_IN_SERVICE;
  const dist = node.writeDist !== null && c.kind[slot] === KIND_WRITE ? node.writeDist : node.dist!;
  let d = sample(dist, node.serviceStream!) * r.slowMult;
  if (node.contention > 0) {
    const u = r.busy / node.workers;
    d *= 1 + node.contention * u * u;
  }
  schedule(sim, sim.now + d, EV_SERVICE_DONE, slot, c.gen[slot]!, 0);
}

/** Starts queued calls while the replica has capacity. */
export function tryDequeue(sim: SimState, r: Replica): void {
  if (r.hung || !serving(r)) return;
  const node = sim.nodes[r.node]!;
  while (r.queue.length > 0 && hasCapacity(node, r)) {
    touch(sim, r);
    startService(sim, r.queue.shift(), r, node);
  }
}

/** SERVICE_DONE: the local work for this call is complete; run the type-specific step. */
export function onServiceDone(sim: SimState, slot: number, gen: number): void {
  const c = sim.calls;
  if (!c.isLive(slot, gen) || c.state[slot] !== CS_IN_SERVICE) return; // aborted by a crash
  const r = sim.replicas[c.calleeReplica[slot]!]!;
  const node = sim.nodes[r.node]!;
  if (node.isAsync) {
    // The worker is freed while the call waits downstream.
    touch(sim, r);
    r.busy--;
  }
  if (node.errorFraction > 0 && node.faultStream!.next() < node.errorFraction) {
    finishCall(sim, slot, ST_ERROR);
  } else {
    switch (node.type) {
      case T_SERVICE:
        serviceStep(sim, slot, node);
        break;
      case T_LOAD_BALANCER:
        lbStep(sim, slot, node);
        break;
      case T_CACHE:
        cacheStep(sim, slot, node);
        break;
      case T_MESSAGE_QUEUE:
        mqStep(sim, slot, node);
        break;
      case T_RATE_LIMITER:
        rlStep(sim, slot, node);
        break;
      case T_CIRCUIT_BREAKER:
        cbStep(sim, slot, node);
        break;
      default: // database
        finishCall(sim, slot, ST_OK);
    }
  }
  tryDequeue(sim, r);
}

/** The callee is done with a call (in service or waiting downstream): answer the caller. */
export function finishCall(sim: SimState, slot: number, status: number): void {
  const c = sim.calls;
  const r = sim.replicas[c.calleeReplica[slot]!]!;
  const node = sim.nodes[r.node]!;
  touch(sim, r);
  if (!node.isAsync) r.busy--;
  r.inFlight--;
  c.state[slot] = CS_DONE;
  removeResident(sim, r, slot);

  const arrivedAt = c.arrivedAt[slot]!;
  const lat = sim.now - arrivedAt;
  node.sketch.add(lat);
  if (status === ST_OK) {
    node.fOk++;
    node.tOk++;
  } else {
    node.fFailed++;
    node.tFailed++;
  }
  if (arrivedAt >= sim.warmup) {
    node.pLatSum += lat;
    node.pLatCount++;
  }
  respond(sim, slot, status);
  tryDequeue(sim, r);
  if (r.state === R_DRAINING) maybeRemoveReplica(sim, r);
}

/**
 * Crash: every resident call (queued, in service, waiting downstream) is aborted and
 * answered UNAVAILABLE (connection reset, amendment A4). The replica is left empty.
 * Pending SERVICE_DONE events go stale (state check); children of aborted calls keep
 * running downstream, and their results are ignored.
 */
export function abortResidents(sim: SimState, r: Replica): void {
  const c = sim.calls;
  const node = sim.nodes[r.node]!;
  touch(sim, r);
  let s = r.resHead;
  while (s >= 0) {
    const next = c.resNext[s]!;
    c.resPrev[s] = -1;
    c.resNext[s] = -1;
    c.state[s] = CS_ABORTED;
    node.tAborted++;
    respond(sim, s, ST_UNAVAILABLE);
    s = next;
  }
  r.resHead = -1;
  r.queue.clear();
  r.busy = 0;
  r.inFlight = 0;
}

/** Marks a replica DOWN (or REMOVED if it was draining anyway) after aborting its calls. */
export function crashReplica(sim: SimState, r: Replica): void {
  abortResidents(sim, r);
  if (r.state === R_DRAINING) maybeRemoveReplica(sim, r);
  else r.state = R_DOWN;
}
