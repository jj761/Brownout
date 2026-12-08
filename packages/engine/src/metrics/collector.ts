// Frames, 1 s timeline and run summary. Observational: never touches RNG
// or scheduling, so collecting metrics cannot change results.
import {
  G,
  NF,
  NODE_TYPES,
  STATUSES,
  type NodeSummary,
  type RunSummary,
  type Status,
} from '@brownout/shared';
import { lbHealthyCount } from '../components/loadBalancer';
import {
  EV_FRAME_FLUSH,
  EV_TIMELINE_TICK,
  R_PROVISIONING,
  R_REMOVED,
  R_UP,
  ST_CIRCUIT_OPEN,
  ST_ERROR,
  ST_RATE_LIMITED,
  ST_REJECTED,
  ST_TIMEOUT,
  ST_UNAVAILABLE,
} from '../core/constants';
import { schedule, touch } from '../model/station';
import type { NodeRt, Replica, SimState } from '../model/state';
import type { Sketch } from './sketch';
import { evaluateSlos } from './slo';

const nanToNull = (v: number): number | null => (Number.isNaN(v) ? null : v);

/** Frame interval (amendment A17): smallest of these that keeps a run ≤ 3,000 frames. */
export function defaultFrameInterval(durationMs: number): number {
  for (const ms of [100, 200, 250, 500, 1000]) if (durationMs / ms <= 3000) return ms;
  return Math.ceil(durationMs / 3000);
}

/** FRAME_FLUSH k: flush the frame ending at k·interval, schedule the next one. */
export function onFrameFlush(sim: SimState, k: number): void {
  flushFrame(sim, sim.now);
  const next = (k + 1) * sim.frameInterval;
  if (next < sim.duration) schedule(sim, next, EV_FRAME_FLUSH, k + 1, 0, 0);
}

/** TIMELINE_TICK k: close the 1 s window ending at k·1000. */
export function onTimelineTick(sim: SimState, k: number): void {
  closeSecond(sim, sim.now);
  const next = (k + 1) * 1000;
  if (next < sim.duration) schedule(sim, next, EV_TIMELINE_TICK, k + 1, 0, 0);
}

/** Flushes the final partial frame and second at the end of the run. */
export function finalizeMetrics(sim: SimState): void {
  if (sim.duration > sim.lastFrameT) flushFrame(sim, sim.duration);
  if (sim.duration > sim.lastSecT) closeSecond(sim, sim.duration);
}

function frameQuantile(s: Sketch, q: number): number {
  return s.count === 0 ? NaN : s.quantile(q);
}

function flushFrame(sim: SimState, tEnd: number): void {
  const len = tEnd - sim.lastFrameT;
  const post = tEnd > sim.warmup;
  let base = 0;
  let buf = sim.frameBuf;
  if (sim.collectFrames) {
    const need = (sim.frameCount + 1) * sim.frameSize;
    if (need > buf.length) {
      const grown = new Float64Array(Math.max(need, buf.length * 2));
      grown.set(buf);
      sim.frameBuf = buf = grown;
    }
    base = sim.frameCount * sim.frameSize;
    const fs = sim.fSketch;
    const ff = sim.fFailByStatus;
    buf[base] = tEnd;
    buf[base + 1] = sim.fRootsSent;
    buf[base + 2] = sim.fRootsOk;
    buf[base + 3] = sim.fRootsFailed;
    buf[base + 4] = len > 0 ? (sim.fRootsOk / len) * 1000 : 0;
    buf[base + 5] = frameQuantile(fs, 0.5);
    buf[base + 6] = frameQuantile(fs, 0.9);
    buf[base + 7] = frameQuantile(fs, 0.99);
    buf[base + 8] = fs.count === 0 ? NaN : fs.max;
    buf[base + 9] = sim.cost.rate;
    buf[base + 10] = sim.inFlightRoots;
    buf[base + 11] = ff[ST_TIMEOUT]!;
    buf[base + 12] = ff[ST_REJECTED]!;
    buf[base + 13] = ff[ST_UNAVAILABLE]!;
    buf[base + 14] = ff[ST_ERROR]!;
    buf[base + 15] = ff[ST_CIRCUIT_OPEN]!;
    buf[base + 16] = ff[ST_RATE_LIMITED]!;
  }

  const nodes = sim.nodes;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;
    let util = 0;
    let queueLen = 0;
    let inFlight = 0;
    let up = 0;
    let total = 0;
    let serving = 0;
    for (const r of node.replicas) {
      if (r.state === R_REMOVED) continue;
      touch(sim, r);
      total++;
      if (r.state !== R_PROVISIONING) {
        if (len > 0) util += r.fBusy / (node.workers * len);
        serving++;
      }
      r.fBusy = 0;
      r.fSys = 0;
      queueLen += r.queue.length;
      inFlight += r.inFlight;
      if (r.state === R_UP) up++;
    }
    util = serving > 0 ? util / serving : 0;
    if (post && util > node.maxUtil) node.maxUtil = util;

    if (sim.collectFrames) {
      const o = base + G + i * NF;
      buf[o] = node.fArrivals;
      buf[o + 1] = node.fOk;
      buf[o + 2] = node.fFailed;
      buf[o + 3] = node.fRejected;
      buf[o + 4] = queueLen;
      buf[o + 5] = util;
      buf[o + 6] = inFlight;
      buf[o + 7] = up;
      buf[o + 8] = total;
      buf[o + 9] = frameQuantile(node.sketch, 0.99);
      buf[o + 10] = extraA(sim, node);
      buf[o + 11] = extraB(sim, node);
    }
    if (node.cache !== null) {
      node.cache.fLookups = 0;
      node.cache.fHits = 0;
    }
    node.fArrivals = 0;
    node.fOk = 0;
    node.fFailed = 0;
    node.fRejected = 0;
    node.sketch.reset();
  }

  const edges = sim.edges;
  const edgeBase = base + G + nodes.length * NF;
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i]!;
    if (sim.collectFrames) {
      const o = edgeBase + i * 3;
      buf[o] = e.fCalls;
      buf[o + 1] = e.fFailures;
      buf[o + 2] = e.fRetries;
    }
    e.fCalls = 0;
    e.fFailures = 0;
    e.fRetries = 0;
  }

  if (sim.collectFrames) sim.frameCount++;
  sim.fRootsSent = 0;
  sim.fRootsOk = 0;
  sim.fRootsFailed = 0;
  sim.fFailByStatus.fill(0);
  sim.fSketch.reset();
  sim.lastFrameT = tEnd;
}

/** Type-specific frame field A. Read-only. */
function extraA(sim: SimState, node: NodeRt): number {
  if (node.cache !== null) {
    return node.cache.fLookups > 0 ? node.cache.fHits / node.cache.fLookups : NaN;
  }
  if (node.mq !== null) return node.mq.len;
  if (node.cb !== null) return node.cb.state;
  if (node.rl !== null) return node.rl.peek(sim.now);
  if (node.db !== null) return node.db.primaryIndex;
  if (node.lb !== null) return lbHealthyCount(sim, node);
  return 0;
}

/** Type-specific frame field B: queue oldest message age, breaker failure rate. */
function extraB(sim: SimState, node: NodeRt): number {
  if (node.mq !== null) return node.mq.len > 0 ? sim.now - node.mq.headEnqueuedAt() : 0;
  if (node.cb !== null) return node.cb.failureRate(sim.now);
  return 0;
}

function closeSecond(sim: SimState, tEnd: number): void {
  const len = tEnd - sim.lastSecT;
  const s = sim.secSketch;
  sim.timeline.push({
    t: tEnd,
    successRps: len > 0 ? (sim.secOk / len) * 1000 : 0,
    errorRps: len > 0 ? (sim.secErr / len) * 1000 : 0,
    p50: s.count === 0 ? null : s.quantile(0.5),
    p99: s.count === 0 ? null : s.quantile(0.99),
    costPerHour: sim.cost.rate,
  });
  sim.secOk = 0;
  sim.secErr = 0;
  s.reset();
  sim.lastSecT = tEnd;
}

/** Copies out frames produced since the last drain. */
export function drainFrames(sim: SimState): {
  buffer: Float64Array;
  count: number;
  frameSize: number;
} {
  const count = sim.frameCount;
  const buffer = sim.frameBuf.slice(0, count * sim.frameSize);
  sim.frameCount = 0;
  return { buffer, count, frameSize: sim.frameSize };
}

/** Post-warmup gauge area integrated up to now, without mutating the replica. */
function postArea(sim: SimState, r: Replica, which: 'busy' | 'sys'): number {
  const area = which === 'busy' ? r.pBusy : r.pSys;
  const now = sim.now;
  if (now <= sim.warmup) return 0;
  const v = which === 'busy' ? r.busy : r.inFlight + r.queue.length;
  return area + v * (now - Math.max(r.last, sim.warmup));
}

function nodeSummary(sim: SimState, node: NodeRt, span: number): NodeSummary {
  let busyArea = 0;
  let sysArea = 0;
  let inSystem = 0;
  let count = 0;
  for (const r of node.replicas) {
    if (r.state === R_REMOVED) continue;
    busyArea += postArea(sim, r, 'busy') / node.workers;
    sysArea += postArea(sim, r, 'sys');
    inSystem += r.inFlight + r.queue.length;
    count++;
  }
  const accepted = node.pStartedNow + node.pEnqueued;
  const out: NodeSummary = {
    id: node.id,
    name: node.name,
    type: NODE_TYPES[node.type]!,
    arrivals: node.tArrivals,
    ok: node.tOk,
    failed: node.tFailed,
    rejected: node.tRejected,
    aborted: node.tAborted,
    inSystemAtEnd: inSystem,
    peakQueue: node.peakQueue,
    avgUtilization: span > 0 && count > 0 ? busyArea / span / count : 0,
    maxUtilization: node.maxUtil,
    avgInSystem: span > 0 ? sysArea / span : 0,
    arrivalRatePerMs: span > 0 ? node.pArrivals / span : 0,
    meanLatencyMs: node.pLatCount > 0 ? node.pLatSum / node.pLatCount : null,
    waitProbability: accepted > 0 ? node.pEnqueued / accepted : null,
    rejectRatio: node.pArrivals > 0 ? node.pRejected / node.pArrivals : null,
  };
  const cache = node.cache;
  if (cache !== null) out.hitRatio = cache.pLookups > 0 ? cache.pHits / cache.pLookups : null;
  const mq = node.mq;
  if (mq !== null) {
    out.queue = {
      backlogAtEnd: mq.len,
      peakBacklog: mq.peakBacklog,
      delivered: mq.delivered,
      deadLettered: mq.deadLettered,
      maxMessageAgeMs: mq.maxAge >= 0 ? mq.maxAge : null,
    };
  }
  return out;
}

export function buildSummary(sim: SimState): RunSummary {
  const span = Math.max(0, sim.now - sim.warmup);
  const ps = sim.pSketch;
  const q = (v: number) => (ps.count === 0 ? null : nanToNull(ps.quantile(v)));
  const failuresByStatus = {} as Record<Exclude<Status, 'OK'>, number>;
  STATUSES.forEach((s, i) => {
    if (s !== 'OK') failuresByStatus[s] = sim.failByStatus[i]!;
  });
  const done = sim.pRootsOk + sim.pRootsFailed;

  const summary: RunSummary = {
    durationMs: sim.duration,
    warmupMs: sim.warmup,
    seed: sim.seed,
    simTimeMs: sim.now,
    final: sim.finished,
    roots: {
      sent: sim.rootsSent,
      ok: sim.rootsOk,
      failed: sim.rootsFailed,
      unfinished: sim.inFlightRoots,
    },
    failuresByStatus,
    successRatio: sim.pRootsSent > 0 ? sim.pRootsOk / sim.pRootsSent : null,
    errorRate: done > 0 ? sim.pRootsFailed / done : null,
    latency: {
      p50: q(0.5),
      p90: q(0.9),
      p99: q(0.99),
      p999: q(0.999),
      max: ps.count === 0 ? null : ps.max,
      mean: ps.count === 0 ? null : ps.mean(),
    },
    goodputRps: span > 0 ? (sim.pRootsOk / span) * 1000 : 0,
    nodes: sim.nodes.map((n) => nodeSummary(sim, n, span)),
    costPerHour: sim.cost.average(sim.now, sim.warmup),
    lateResponses: sim.lateResponses,
    expiredDropped: sim.expiredDropped,
    retriesTotal: sim.retriesTotal,
    eventsProcessed: sim.eventsProcessed,
    timeline: sim.timeline.slice(),
  };
  const slo = evaluateSlos(sim.scenario, summary);
  if (slo) summary.slo = slo;
  return summary;
}
