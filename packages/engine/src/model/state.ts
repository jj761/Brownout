import {
  STATUSES,
  type Design,
  type EdgeConfig,
  type Scenario,
  type SimLogEntry,
  type TimelinePoint,
  type TraceHop,
} from '@brownout/shared';
import { CallPool } from '../core/callPool';
import {
  APPLIES_ALL,
  APPLIES_READ,
  APPLIES_WRITE,
  BACKOFF_EXPONENTIAL,
  BACKOFF_FIXED,
  BACKOFF_NONE,
  JITTER_EQUAL,
  JITTER_FULL,
  JITTER_NONE,
  R_UP,
  STATUS_COUNT,
} from '../core/constants';
import type { CompiledDist, ZipfSampler } from '../core/distributions';
import { EventQueue } from '../core/eventQueue';
import { RingQueue } from '../core/ringQueue';
import type { Stream } from '../core/rng';
import { CostTracker } from '../metrics/cost';
import { Sketch } from '../metrics/sketch';
import type { ArrivalProcess } from '../traffic/arrivals';
import type { AutoscaleState } from '../components/autoscaling';
import type { CacheState } from '../components/cache';
import type { CbState } from '../components/circuitBreaker';
import type { DbState } from '../components/database';
import type { LbState } from '../components/loadBalancer';
import type { MqState } from '../components/messageQueue';
import type { RlState } from '../components/rateLimiter';
import type { FaultTimeline } from './faults';

/** One instance of a station (a service replica, a DB primary or replica, ...). */
export class Replica {
  state = R_UP;
  hung = false;
  slowMult = 1;
  /** Active crash / zone-outage faults on this replica (overlapping faults stack). */
  downCount = 0;
  hangCount = 0;
  /** Multipliers of the active slow faults; slowMult is their product. */
  readonly slowFaults: number[] = [];
  /** Bumped when autoscaling reuses this slot, so stale REPLICA_READY events are ignored. */
  epoch = 0;

  busy = 0;
  /** Calls in service or waiting downstream (amendment A5). */
  inFlight = 0;
  readonly queue = new RingQueue(16);
  /** Head of the intrusive resident-call list (amendment A4). */
  resHead = -1;
  /** Calls that arrived at this replica since the start (observational). */
  arrivals = 0;

  // Time-weighted gauges: busy workers and calls in system (queued + inFlight).
  last = 0;
  fBusy = 0;
  fSys = 0;
  pBusy = 0;
  pSys = 0;
  /** Busy area since the last autoscaling evaluation. */
  aBusy = 0;

  constructor(
    /** Global replica id (index into SimState.replicas). */
    readonly id: number,
    readonly node: number,
    /** Index within its node. */
    readonly index: number,
    /** -1 = regional (immune to zone outages, amendment A6). */
    public zone: number,
  ) {}
}

export class NodeRt {
  readonly replicas: Replica[] = [];
  /** Round-robin cursor of the node router. */
  rr = 0;
  readonly outEdges: number[] = [];

  workers = 1;
  queueCap = 0;
  isAsync = false;
  maxInFlight = Infinity;
  /** Drop calls whose deadline passed before service starts (services only). */
  deadlineProp = false;
  /** Child calls inherit this node's deadline (pass-throughs, propagating services). */
  propagates = false;
  /** Service fan-out mode. */
  isParallel = false;
  /** Service time (reads, for databases). */
  dist: CompiledDist | null = null;
  /** Databases: write service time. */
  writeDist: CompiledDist | null = null;
  /** Databases: contention multiplier 1 + α·u². */
  contention = 0;
  serviceStream: Stream | null = null;
  /** Zone count for replicas added at runtime. */
  zones = 1;

  // errorRate faults.
  readonly errorFaults: number[] = [];
  errorFraction = 0;
  faultStream: Stream | null = null;

  // Component state (null unless the node is of that type).
  lb: LbState | null = null;
  cache: CacheState | null = null;
  db: DbState | null = null;
  mq: MqState | null = null;
  rl: RlState | null = null;
  cb: CbState | null = null;
  autoscale: AutoscaleState | null = null;

  // Per-frame counters.
  fArrivals = 0;
  fOk = 0;
  fFailed = 0;
  fRejected = 0;
  readonly sketch = new Sketch();

  // Whole-run counters.
  tArrivals = 0;
  tOk = 0;
  tFailed = 0;
  tRejected = 0;
  tAborted = 0;
  peakQueue = 0;

  // Post-warmup statistics.
  pArrivals = 0;
  pStartedNow = 0;
  pEnqueued = 0;
  pRejected = 0;
  pLatSum = 0;
  pLatCount = 0;
  maxUtil = 0;

  constructor(
    readonly index: number,
    readonly id: string,
    readonly name: string,
    readonly type: number,
  ) {}
}

/** Retry policy as numbers (also used directly by the retry tests). */
export interface RetryParams {
  backoff: number;
  baseMs: number;
  maxMs: number;
  jitter: number;
}

const BACKOFF_CODES = {
  none: BACKOFF_NONE,
  fixed: BACKOFF_FIXED,
  exponential: BACKOFF_EXPONENTIAL,
};
const JITTER_CODES = { none: JITTER_NONE, full: JITTER_FULL, equal: JITTER_EQUAL };
const APPLIES_CODES = { all: APPLIES_ALL, read: APPLIES_READ, write: APPLIES_WRITE };

export class EdgeRt implements RetryParams {
  /** Event-queue lanes: this edge's arrivals, responses and timeouts are each in time order. */
  laneArrival = -1;
  laneResponse = -1;
  laneTimeout = -1;
  partitioned = false;
  partitionCount = 0;

  readonly latency: number;
  readonly timeout: number;
  readonly maxAttempts: number;
  readonly backoff: number;
  readonly baseMs: number;
  readonly maxMs: number;
  readonly jitter: number;
  /** Bit i set = status i is retried. */
  readonly retryMask: number;
  readonly callProb: number;
  readonly appliesTo: number;

  fCalls = 0;
  fFailures = 0;
  fRetries = 0;
  tCalls = 0;
  tFailures = 0;
  tRetries = 0;

  constructor(
    readonly index: number,
    readonly id: string,
    readonly source: number,
    readonly target: number,
    cfg: EdgeConfig,
    readonly retryStream: Stream,
    readonly fanoutStream: Stream,
  ) {
    this.latency = cfg.latencyMs;
    this.timeout = cfg.timeoutMs;
    const r = cfg.retry;
    this.maxAttempts = r.maxAttempts;
    this.backoff = BACKOFF_CODES[r.backoff];
    this.baseMs = r.baseMs;
    this.maxMs = r.maxMs;
    this.jitter = JITTER_CODES[r.jitter];
    let mask = 0;
    for (const s of r.retryOn) mask |= 1 << STATUSES.indexOf(s);
    this.retryMask = mask;
    this.callProb = cfg.callProbability;
    this.appliesTo = APPLIES_CODES[cfg.appliesTo];
  }
}

export interface SimHooks {
  /** Test hook: called with the sim time of every root request. Observational only. */
  onRoot?: (t: number) => void;
  /** Test hook: called when a root reaches its final outcome. Observational only. */
  onRootFinished?: (rootSentAt: number, t: number, status: number) => void;
}

/** All mutable simulation state. Handlers are module functions taking this as first arg. */
export class SimState {
  now = 0;
  finished = false;
  eventsProcessed = 0;

  readonly q = new EventQueue();
  readonly calls = new CallPool();
  readonly nodes: NodeRt[] = [];
  readonly edges: EdgeRt[] = [];
  readonly replicas: Replica[] = [];
  readonly nodeIndex = new Map<string, number>();
  readonly edgeIndex = new Map<string, number>();

  clientNode = -1;
  clientEdge = -1;
  /** Bumped whenever the set of routable replicas changes (load balancers rebuild lazily). */
  topologyVersion = 0;
  /** Number of partitioned edges (fast path: 0 skips the per-call checks). */
  partitions = 0;
  faults!: FaultTimeline;

  // Traffic.
  arrivals!: ArrivalProcess;
  mixStream!: Stream;
  keyStream!: Stream;
  zipf!: ZipfSampler;
  readRatio = 1;
  rootCounter = 0;

  // Roots: whole run.
  rootsSent = 0;
  rootsOk = 0;
  rootsFailed = 0;
  inFlightRoots = 0;
  readonly failByStatus = new Float64Array(STATUS_COUNT);
  // Roots: current frame.
  fRootsSent = 0;
  fRootsOk = 0;
  fRootsFailed = 0;
  readonly fFailByStatus = new Float64Array(STATUS_COUNT);
  readonly fSketch = new Sketch();
  // Roots: post-warmup (by first-attempt send time).
  pRootsSent = 0;
  pRootsOk = 0;
  pRootsFailed = 0;
  readonly pSketch = new Sketch();

  lateResponses = 0;
  expiredDropped = 0;
  retriesTotal = 0;

  // Frames.
  frameInterval = 100;
  collectFrames = true;
  frameSize = 0;
  frameBuf = new Float64Array(0);
  frameCount = 0;
  lastFrameT = 0;

  // 1 s timeline.
  readonly timeline: TimelinePoint[] = [];
  secOk = 0;
  secErr = 0;
  readonly secSketch = new Sketch();
  lastSecT = 0;

  readonly cost = new CostTracker();

  // Observability (never read by the simulation itself).
  traceEvery = 0;
  traces: TraceHop[] = [];
  tracesDropped = 0;
  logs: SimLogEntry[] = [];
  logsDropped = 0;

  constructor(
    readonly design: Design,
    readonly scenario: Scenario,
    readonly seed: string,
    readonly duration: number,
    readonly warmup: number,
    readonly hooks: SimHooks,
  ) {}
}
