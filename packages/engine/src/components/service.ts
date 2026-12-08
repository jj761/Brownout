// Service component: generic station plus downstream fan-out.
import { CS_WAITING } from '../core/callPool';
import { APPLIES_ALL, ST_OK } from '../core/constants';
import { sendChild } from '../model/calls';
import { finishCall } from '../model/station';
import type { EdgeRt, NodeRt, SimState } from '../model/state';

/** Does this call make the call on edge `e`? Draws the fan-out stream only when 0 < p < 1. */
function applies(e: EdgeRt, kind: number): boolean {
  if (e.appliesTo !== APPLIES_ALL && e.appliesTo !== kind + 1) return false;
  const p = e.callProb;
  if (p >= 1) return true;
  if (p <= 0) return false;
  return e.fanoutStream.next() < p;
}

/**
 * Sequential mode: issues the next applicable child, starting at out-edge position
 * `nextChild`. Returns false if none is left.
 */
function sendNextSequential(sim: SimState, slot: number, node: NodeRt): boolean {
  const c = sim.calls;
  const out = node.outEdges;
  const kind = c.kind[slot]!;
  for (let i = c.nextChild[slot]!; i < out.length; i++) {
    const ei = out[i]!;
    if (!applies(sim.edges[ei]!, kind)) continue;
    c.nextChild[slot] = i + 1;
    c.state[slot] = CS_WAITING;
    sendChild(sim, slot, ei, i);
    return true;
  }
  return false;
}

/** Type-specific step at SERVICE_DONE. */
export function serviceStep(sim: SimState, slot: number, node: NodeRt): void {
  const out = node.outEdges;
  if (out.length === 0) {
    finishCall(sim, slot, ST_OK);
    return;
  }
  const c = sim.calls;
  if (!node.isParallel) {
    c.nextChild[slot] = 0;
    if (!sendNextSequential(sim, slot, node)) finishCall(sim, slot, ST_OK);
    return;
  }
  const kind = c.kind[slot]!;
  let n = 0;
  for (let i = 0; i < out.length; i++) {
    const ei = out[i]!;
    if (!applies(sim.edges[ei]!, kind)) continue;
    if (n === 0) {
      c.state[slot] = CS_WAITING;
      c.aggStatus[slot] = ST_OK;
    }
    n++;
    sendChild(sim, slot, ei, i);
  }
  if (n === 0) finishCall(sim, slot, ST_OK);
  else c.pendingChildren[slot] = n;
}

/** A logical child (after retries) finished: fail fast, continue, or join. */
export function serviceChildDone(
  sim: SimState,
  parent: number,
  status: number,
  node: NodeRt,
): void {
  const c = sim.calls;
  if (!node.isParallel) {
    if (status !== ST_OK) finishCall(sim, parent, status);
    else if (!sendNextSequential(sim, parent, node)) finishCall(sim, parent, ST_OK);
    return;
  }
  if (status !== ST_OK && c.aggStatus[parent] === ST_OK) c.aggStatus[parent] = status;
  const left = c.pendingChildren[parent]! - 1;
  c.pendingChildren[parent] = left;
  if (left === 0) finishCall(sim, parent, c.aggStatus[parent]!);
}
