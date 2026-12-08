// Fault timeline (amendment A3). Scheduled faults and live injections share one sorted
// list of start/end actions. Rule: an action at time t is applied after every heap
// event with time ≤ t and before any event with time > t, so a live injection at now()
// and a scheduled fault at the same time produce identical runs.
import { replicaCount, type Fault, type FaultRecord } from '@brownout/shared';
import { R_DOWN, R_DRAINING, R_REMOVED, R_UP } from '../core/constants';
import { dbOnCrash } from '../components/database';
import { mqPump } from '../components/messageQueue';
import { log } from '../metrics/observe';
import { crashReplica, touch, tryDequeue } from './station';
import type { NodeRt, Replica, SimState } from './state';

const FA_START = 0;
const FA_END = 1;

export class FaultRt {
  started = false;
  ended = false;
  endT: number | null = null;
  /** Replicas affected, resolved when the fault starts (so the end undoes exactly them). */
  targets: Replica[] = [];

  constructor(
    readonly id: number,
    readonly source: 'scenario' | 'live',
    readonly fault: Fault,
    readonly startT: number,
  ) {}
}

interface Action {
  t: number;
  seq: number;
  kind: number;
  rec: FaultRt;
}

export class FaultTimeline {
  /** Pending actions sorted by (t, seq); applied ones are before `head`. */
  private readonly actions: Action[] = [];
  private head = 0;
  private seq = 0;
  readonly records: FaultRt[] = [];
  /** Time of the next pending action, Infinity if none. */
  next = Infinity;

  add(t: number, kind: number, rec: FaultRt): void {
    const a: Action = { t, seq: this.seq++, kind, rec };
    let i = this.actions.length;
    while (i > this.head && this.actions[i - 1]!.t > t) i--;
    this.actions.splice(i, 0, a);
    this.next = this.actions[this.head]!.t;
  }

  shift(): Action {
    const a = this.actions[this.head++]!;
    this.next = this.head < this.actions.length ? this.actions[this.head]!.t : Infinity;
    return a;
  }
}

/** Builds the timeline from the scenario's scheduled faults (ids 0..n-1, in order). */
export function buildTimeline(sim: SimState): FaultTimeline {
  const tl = new FaultTimeline();
  sim.scenario.faults.forEach((sf, i) => {
    const rec = new FaultRt(i, 'scenario', sf.fault, sf.atMs);
    tl.records.push(rec);
    tl.add(sf.atMs, FA_START, rec);
    if (sf.durationMs !== undefined) {
      rec.endT = sf.atMs + sf.durationMs;
      tl.add(rec.endT, FA_END, rec);
    }
  });
  return tl;
}

/** Applies the next pending action (the loop checks that it is due). */
export function applyNextFault(sim: SimState): void {
  const a = sim.faults.shift();
  sim.now = a.t;
  if (a.kind === FA_START) startFault(sim, a.rec);
  else endFault(sim, a.rec);
}

/** Applies every action due at now, unless heap events at now are still pending. */
function applyDue(sim: SimState): void {
  if (sim.q.peekTime() <= sim.now) return; // the next advanceTo applies them in order
  while (sim.faults.next <= sim.now) applyNextFault(sim);
}

function replicaLabel(ref: number | 'all'): string {
  return ref === 'all' ? 'all replicas' : `replica ${ref}`;
}

function describe(sim: SimState, f: Fault): string {
  const nodeName = (id: string) => sim.nodes[sim.nodeIndex.get(id)!]!.name;
  switch (f.kind) {
    case 'crash':
      return `Crash: ${nodeName(f.nodeId)} ${replicaLabel(f.replica)}`;
    case 'hang':
      return `Hang: ${nodeName(f.nodeId)} ${replicaLabel(f.replica)}`;
    case 'slow':
      return `Slow ×${f.multiplier}: ${nodeName(f.nodeId)} ${replicaLabel(f.replica)}`;
    case 'errorRate':
      return `Errors ${Math.round(f.fraction * 100)}%: ${nodeName(f.nodeId)}`;
    case 'partition': {
      const e = sim.edges[sim.edgeIndex.get(f.edgeId)!]!;
      return `Partition: ${sim.nodes[e.source]!.name} → ${sim.nodes[e.target]!.name}`;
    }
    case 'zoneOutage':
      return `Zone outage: zone ${'ABC'[f.zone]}`;
  }
}

/** Replicas a node-level fault applies to; "all" means every deployed replica. */
function resolveReplicas(sim: SimState, nodeId: string, ref: number | 'all'): Replica[] {
  const node = sim.nodes[sim.nodeIndex.get(nodeId)!]!;
  if (ref === 'all') return node.replicas.filter((r) => r.state !== R_REMOVED);
  const r = node.replicas[ref];
  return r ? [r] : [];
}

function crashInc(sim: SimState, r: Replica): void {
  r.downCount++;
  if (r.downCount !== 1 || (r.state !== R_UP && r.state !== R_DRAINING)) return;
  const node = sim.nodes[r.node]!;
  crashReplica(sim, r);
  if (node.cache !== null) node.cache.clear(); // cold restart
  if (node.db !== null) dbOnCrash(sim, node, r);
}

function crashDec(sim: SimState, r: Replica): void {
  r.downCount--;
  if (r.downCount !== 0 || r.state !== R_DOWN) return;
  // Recovery: back UP and empty (caches come back cold).
  touch(sim, r);
  r.state = R_UP;
  const node = sim.nodes[r.node]!;
  if (node.mq !== null) mqPump(sim, node);
}

function recomputeSlow(r: Replica): void {
  let m = 1;
  for (const x of r.slowFaults) m *= x;
  r.slowMult = m;
}

function recomputeErrors(node: NodeRt): void {
  let f = 0;
  for (const x of node.errorFaults) if (x > f) f = x;
  node.errorFraction = f;
}

function removeOne(list: number[], v: number): void {
  const i = list.indexOf(v);
  if (i >= 0) list.splice(i, 1);
}

function startFault(sim: SimState, rec: FaultRt): void {
  if (rec.started) return;
  rec.started = true;
  const f = rec.fault;
  switch (f.kind) {
    case 'crash':
      rec.targets = resolveReplicas(sim, f.nodeId, f.replica);
      for (const r of rec.targets) crashInc(sim, r);
      break;
    case 'hang':
      rec.targets = resolveReplicas(sim, f.nodeId, f.replica);
      for (const r of rec.targets) {
        r.hangCount++;
        r.hung = true;
      }
      break;
    case 'slow':
      rec.targets = resolveReplicas(sim, f.nodeId, f.replica);
      for (const r of rec.targets) {
        r.slowFaults.push(f.multiplier);
        recomputeSlow(r);
      }
      break;
    case 'errorRate': {
      const node = sim.nodes[sim.nodeIndex.get(f.nodeId)!]!;
      node.errorFaults.push(f.fraction);
      recomputeErrors(node);
      break;
    }
    case 'partition': {
      const e = sim.edges[sim.edgeIndex.get(f.edgeId)!]!;
      if (++e.partitionCount === 1) {
        e.partitioned = true;
        sim.partitions++;
      }
      break;
    }
    case 'zoneOutage':
      // Regional components (LB, limiter, breaker) have zone -1 (amendment A6).
      rec.targets = sim.replicas.filter((r) => r.zone === f.zone);
      for (const r of rec.targets) crashInc(sim, r);
      break;
  }
  logFault(sim, rec, 'FAULT_START');
}

function endFault(sim: SimState, rec: FaultRt): void {
  if (!rec.started || rec.ended) return;
  rec.ended = true;
  const f = rec.fault;
  switch (f.kind) {
    case 'crash':
    case 'zoneOutage':
      for (const r of rec.targets) crashDec(sim, r);
      break;
    case 'hang':
      for (const r of rec.targets) {
        if (--r.hangCount > 0) continue;
        r.hung = false;
        tryDequeue(sim, r);
        const node = sim.nodes[r.node]!;
        if (node.mq !== null) mqPump(sim, node);
      }
      break;
    case 'slow':
      for (const r of rec.targets) {
        removeOne(r.slowFaults, f.multiplier);
        recomputeSlow(r);
      }
      break;
    case 'errorRate': {
      const node = sim.nodes[sim.nodeIndex.get(f.nodeId)!]!;
      removeOne(node.errorFaults, f.fraction);
      recomputeErrors(node);
      break;
    }
    case 'partition': {
      const e = sim.edges[sim.edgeIndex.get(f.edgeId)!]!;
      if (--e.partitionCount === 0) {
        e.partitioned = false;
        sim.partitions--;
      }
      break;
    }
  }
  logFault(sim, rec, 'FAULT_END');
}

function logFault(sim: SimState, rec: FaultRt, code: 'FAULT_START' | 'FAULT_END'): void {
  const f = rec.fault;
  const text = describe(sim, f);
  const msg = code === 'FAULT_START' ? text : `Recovered: ${text}`;
  const level = code === 'FAULT_START' ? 'warn' : 'info';
  if (f.kind === 'partition') log(sim, level, code, msg, undefined, f.edgeId);
  else if (f.kind === 'zoneOutage') log(sim, level, code, msg);
  else log(sim, level, code, msg, f.nodeId);
}

/** Throws if a live fault refers to something that does not exist. */
function checkFault(sim: SimState, f: Fault): void {
  if (f.kind === 'zoneOutage') return;
  if (f.kind === 'partition') {
    if (!sim.edgeIndex.has(f.edgeId)) throw new Error(`unknown edge "${f.edgeId}"`);
    return;
  }
  const i = sim.nodeIndex.get(f.nodeId);
  if (i === undefined) throw new Error(`unknown node "${f.nodeId}"`);
  if ('replica' in f && f.replica !== 'all' && f.replica >= replicaCount(sim.design.nodes[i]!)) {
    throw new Error(`node "${f.nodeId}" has no replica ${f.replica}`);
  }
}

const FAULT_FIELDS = ['kind', 'nodeId', 'replica', 'multiplier', 'fraction', 'edgeId', 'zone'];

function sameFault(a: Fault, b: Fault): boolean {
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  return FAULT_FIELDS.every((k) => x[k] === y[k]);
}

/** Live chaos: starts `fault` at now (amendment A3). Returns its id and timeline time. */
export function injectFault(
  sim: SimState,
  fault: Fault,
  durationMs?: number,
): { id: number; atMs: number } {
  if (sim.finished) throw new Error('the run has finished');
  checkFault(sim, fault);
  if (durationMs !== undefined && !(durationMs > 0)) {
    throw new RangeError('durationMs must be positive');
  }
  const tl = sim.faults;
  const rec = new FaultRt(tl.records.length, 'live', fault, sim.now);
  tl.records.push(rec);
  tl.add(sim.now, FA_START, rec);
  if (durationMs !== undefined) {
    rec.endT = sim.now + durationMs;
    tl.add(rec.endT, FA_END, rec);
  }
  applyDue(sim);
  return { id: rec.id, atMs: rec.startT };
}

/**
 * Ends an active fault (by id, or the earliest active one equal to `ref`) at now.
 * Returns the end time, or null if no such fault is active. The end time is computed
 * as start + (now − start) so that a replay with durationMs = now − start ends at
 * exactly the same float.
 */
export function clearFault(sim: SimState, ref: number | Fault): number | null {
  if (sim.finished) return null;
  const now = sim.now;
  const live = (r: FaultRt) => !r.ended && r.startT <= now && !(r.endT !== null && r.endT <= now);
  const tl = sim.faults;
  const rec =
    typeof ref === 'number'
      ? tl.records[ref]
      : tl.records.find((r) => live(r) && sameFault(r.fault, ref));
  if (rec === undefined || !live(rec)) return null;
  const end = Math.max(now, rec.startT + (now - rec.startT));
  rec.endT = end;
  tl.add(end, FA_END, rec);
  applyDue(sim);
  return end;
}

export function faultRecords(sim: SimState): FaultRecord[] {
  return sim.faults.records.map((r) => ({
    id: r.id,
    source: r.source,
    fault: r.fault,
    startMs: r.startT,
    endMs: r.endT,
  }));
}
