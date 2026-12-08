// Throttled reads of the current run's frames for node cards and edges. Components
// re-render on runStore.frameTick (4–10 Hz), never per frame.
import { useController } from '../sim/context';
import type { FrameStore } from '../sim/frameStore';
import { useRunStore } from '../stores/runStore';

/** Metrics are averaged over about this much sim time so labels do not flicker. */
const SMOOTH_MS = 1000;

/** Frame to display: the one at the scrub position, else the latest (−1 if none). */
export function useFrameIndex(): number {
  const ctrl = useController();
  const tick = useRunStore((s) => s.frameTick);
  const viewTime = useRunStore((s) => s.viewTime);
  if (tick === 0) return -1;
  return viewTime === null ? ctrl.frames.count - 1 : ctrl.frames.indexAt(viewTime);
}

/** Frames [first, last] covering about SMOOTH_MS of sim time ending at `last`. */
function windowStart(f: FrameStore, last: number): number {
  const from = f.tEnd(last) - SMOOTH_MS;
  let i = last;
  while (i > 0 && f.tEnd(i - 1) > from) i--;
  return i;
}

export interface NodeStats {
  rps: number;
  /** Root requests sent and succeeded per second (for the client card). */
  rootsRps: number;
  rootsOkRps: number;
  rootsFailRps: number;
  okRps: number;
  failRps: number;
  util: number;
  queueLen: number;
  inFlight: number;
  replicasUp: number;
  replicasTotal: number;
  localP99: number;
  extraA: number;
  extraB: number;
}

export function useNodeStats(nodeId: string): NodeStats | null {
  const ctrl = useController();
  const i = useFrameIndex();
  const n = ctrl.nodeIndex.get(nodeId);
  if (i < 0 || n === undefined) return null;
  const f = ctrl.frames;
  const first = windowStart(f, i);
  let arrivals = 0;
  let ok = 0;
  let failed = 0;
  let util = 0;
  let roots = 0;
  let rootsOk = 0;
  let rootsFailed = 0;
  for (let k = first; k <= i; k++) {
    roots += f.global(k, 'rootsSent');
    rootsOk += f.global(k, 'rootsOk');
    rootsFailed += f.global(k, 'rootsFailed');
    arrivals += f.node(k, n, 'arrivals');
    ok += f.node(k, n, 'ok');
    failed += f.node(k, n, 'failed') + f.node(k, n, 'rejected');
    util += f.node(k, n, 'utilization');
  }
  const span = f.tEnd(i) - (first > 0 ? f.tEnd(first - 1) : 0);
  const per = span > 0 ? 1000 / span : 0;
  return {
    rps: arrivals * per,
    rootsRps: roots * per,
    rootsOkRps: rootsOk * per,
    rootsFailRps: rootsFailed * per,
    okRps: ok * per,
    failRps: failed * per,
    util: util / (i - first + 1),
    queueLen: f.node(i, n, 'queueLen'),
    inFlight: f.node(i, n, 'inFlight'),
    replicasUp: f.node(i, n, 'replicasUp'),
    replicasTotal: f.node(i, n, 'replicasTotal'),
    localP99: f.node(i, n, 'localP99'),
    extraA: f.node(i, n, 'extraA'),
    extraB: f.node(i, n, 'extraB'),
  };
}

export interface EdgeStats {
  callsPerSec: number;
  failureRatio: number;
  retriesPerSec: number;
}

export function useEdgeStats(edgeId: string): EdgeStats | null {
  const ctrl = useController();
  const i = useFrameIndex();
  const e = ctrl.edgeIndex.get(edgeId);
  if (i < 0 || e === undefined) return null;
  const f = ctrl.frames;
  const first = windowStart(f, i);
  let calls = 0;
  let fails = 0;
  let retries = 0;
  for (let k = first; k <= i; k++) {
    calls += f.edge(k, e, 'calls');
    fails += f.edge(k, e, 'failures');
    retries += f.edge(k, e, 'retries');
  }
  const span = f.tEnd(i) - (first > 0 ? f.tEnd(first - 1) : 0);
  const per = span > 0 ? 1000 / span : 0;
  return {
    callsPerSec: calls * per,
    failureRatio: calls > 0 ? Math.min(1, fails / calls) : 0,
    retriesPerSec: retries * per,
  };
}
