// The client: emits root requests and records their outcomes.
import { KIND_READ, KIND_WRITE } from '../core/callPool';
import { EV_SOURCE_NEXT, PARENT_ROOT, ST_OK } from '../core/constants';
import { issueCall } from '../model/calls';
import { schedule } from '../model/station';
import type { SimState } from '../model/state';

/** SOURCE_NEXT: emit one root, then schedule the next arrival. */
export function onSourceNext(sim: SimState): void {
  emitRoot(sim);
  const t = sim.arrivals.next(sim.now);
  if (t !== Infinity) schedule(sim, t, EV_SOURCE_NEXT, 0, 0, 0);
}

function emitRoot(sim: SimState): void {
  const now = sim.now;
  const kind = sim.mixStream.next() < sim.readRatio ? KIND_READ : KIND_WRITE;
  const key = sim.zipf.sample(sim.keyStream);
  const rootId = sim.rootCounter++;
  sim.rootsSent++;
  sim.fRootsSent++;
  if (now >= sim.warmup) sim.pRootsSent++;
  sim.inFlightRoots++;
  sim.hooks.onRoot?.(now);
  issueCall(sim, PARENT_ROOT, 0, 0, sim.clientEdge, kind, key, rootId, now, 1, Infinity, -1);
}

/** A root request reached its final outcome (success, or failure after any retries). */
export function rootFinished(sim: SimState, slot: number, status: number): void {
  const rootSentAt = sim.calls.rootSentAt[slot]!;
  const post = rootSentAt >= sim.warmup;
  sim.inFlightRoots--;
  if (status === ST_OK) {
    const lat = sim.now - rootSentAt;
    sim.rootsOk++;
    sim.fRootsOk++;
    sim.fSketch.add(lat);
    sim.secOk++;
    sim.secSketch.add(lat);
    if (post) {
      sim.pRootsOk++;
      sim.pSketch.add(lat);
    }
  } else {
    sim.rootsFailed++;
    sim.fRootsFailed++;
    sim.failByStatus[status]!++;
    sim.fFailByStatus[status]!++;
    sim.secErr++;
    if (post) sim.pRootsFailed++;
  }
  sim.hooks.onRootFinished?.(rootSentAt, sim.now, status);
}
