// Owns the simulation worker. Frames and trace hops go into non-reactive
// stores; everything React renders goes through runStore at a throttled rate.
import {
  rateAt,
  type Design,
  type Fault,
  type FrameLayout,
  type MainToWorker,
  type Scenario,
  type SimSpeed,
  type TraceHop,
  type WorkerToMain,
} from '@brownout/shared';
import { initialRunState, LOG_LIMIT, useRunStore } from '../stores/runStore';
import { FrameStore } from './frameStore';

/** Reactive updates (frame ticks, log batches) are pushed at most this often. */
const THROTTLE_MS = 125;
/** Target number of newly traced roots per real second. */
export const TRACED_ROOTS_PER_SEC = 150;
/** Trace hops kept for the overlay; the oldest are dropped beyond this. */
export const MAX_HOPS = 3000;

export interface WorkerLike {
  postMessage(msg: MainToWorker): void;
  terminate(): void;
  onmessage: ((e: MessageEvent<WorkerToMain>) => void) | null;
}

export interface RunDoc {
  design: Design;
  scenario: Scenario;
  seed: string;
}

export function createSimWorker(): WorkerLike {
  return new Worker(new URL('./sim.worker.ts', import.meta.url), {
    type: 'module',
  }) as unknown as WorkerLike;
}

export class SimController {
  readonly frames = new FrameStore();
  /** Trace hops not yet expired, in arrival order (the overlay prunes them). */
  hops: TraceHop[] = [];
  /** Design and scenario of the current run (frames index nodes and edges by their order). */
  run: RunDoc | null = null;
  nodeIndex = new Map<string, number>();
  edgeIndex = new Map<string, number>();

  private worker: WorkerLike | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private framesDirty = false;
  private pendingLog: WorkerToMain[] = [];
  private traceEvery = 0;
  private lastTraceAdjust = 0;

  // Sim-time clock for the overlay: the last known sim time and when it was learned.
  private anchorSim = 0;
  private anchorWall = 0;
  private shownTime = 0;

  constructor(
    private readonly makeWorker: () => WorkerLike = createSimWorker,
    /** Newly traced roots per real second; raised only to stress-test the overlay. */
    private readonly tracedRootsPerSec = TRACED_ROOTS_PER_SEC,
  ) {}

  private ensureWorker(): WorkerLike {
    if (this.worker === null) {
      this.worker = this.makeWorker();
      this.worker.onmessage = (e) => this.onMessage(e.data);
      this.timer = setInterval(() => this.pump(), THROTTLE_MS);
    }
    return this.worker;
  }

  private send(msg: MainToWorker): void {
    this.ensureWorker().postMessage(msg);
  }

  get hasRun(): boolean {
    return this.run !== null;
  }

  /** Starts a fresh run of `doc` (paused at t = 0). */
  start(doc: RunDoc): void {
    this.clear();
    this.run = doc;
    doc.design.nodes.forEach((n, i) => this.nodeIndex.set(n.id, i));
    doc.design.edges.forEach((e, i) => this.edgeIndex.set(e.id, i));
    useRunStore.setState({
      ...initialRunState(),
      status: 'paused',
      seed: doc.seed,
      durationMs: doc.scenario.durationMs,
    });
    this.setTraceEvery(this.wantedTraceEvery(rateAt(doc.scenario.traffic.shape, 0)));
    this.send({ t: 'init', design: doc.design, scenario: doc.scenario, seed: doc.seed });
  }

  /** Discards the current run (the next play starts a new one). */
  reset(): void {
    if (this.worker !== null) this.send({ t: 'pause' });
    this.clear();
    useRunStore.setState({ ...initialRunState() });
  }

  private clear(): void {
    this.run = null;
    this.nodeIndex.clear();
    this.edgeIndex.clear();
    this.frames.reset(null);
    this.hops = [];
    this.pendingLog = [];
    this.framesDirty = false;
    this.anchorSim = 0;
    this.anchorWall = performance.now();
    this.shownTime = 0;
  }

  play(doc: () => RunDoc): void {
    const st = useRunStore.getState().status;
    if (st === 'idle' || st === 'done' || st === 'error' || this.run === null) this.start(doc());
    useRunStore.setState({ status: 'playing', viewTime: null });
    this.anchorWall = performance.now();
    this.send({ t: 'play', speed: useRunStore.getState().speed });
  }

  pause(): void {
    if (useRunStore.getState().status !== 'playing') return;
    useRunStore.setState({ status: 'paused' });
    this.send({ t: 'pause' });
  }

  step(doc: () => RunDoc, simMs = 1000): void {
    const st = useRunStore.getState().status;
    if (st === 'idle' || st === 'done' || st === 'error' || this.run === null) this.start(doc());
    useRunStore.setState({ status: 'paused', viewTime: null });
    this.send({ t: 'step', simMs });
  }

  setSpeed(speed: SimSpeed): void {
    useRunStore.setState({ speed });
    if (this.worker !== null) this.send({ t: 'setSpeed', speed });
    this.adjustTracing(true);
  }

  inject(fault: Fault, durationMs?: number): void {
    const st = useRunStore.getState().status;
    if (this.run === null || st === 'done' || st === 'idle' || st === 'error') return;
    this.send(
      durationMs === undefined ? { t: 'inject', fault } : { t: 'inject', fault, durationMs },
    );
  }

  clearFault(faultId: number): void {
    if (this.run === null) return;
    this.send({ t: 'clearFault', faultId });
  }

  dispose(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    if (this.worker !== null) {
      this.worker.postMessage({ t: 'dispose' });
      this.worker.terminate();
    }
    this.worker = null;
    this.clear();
  }

  /** Sim time to draw the overlay at: extrapolated between worker updates, never backwards. */
  displayTime(now = performance.now()): number {
    const st = useRunStore.getState();
    let t = this.anchorSim;
    if (st.status === 'playing') {
      const rate = st.speed === 'max' || st.lagging ? st.effectiveSpeed : st.speed;
      const ahead = Math.min(now - this.anchorWall, 300) * rate;
      t = this.anchorSim + Math.max(0, ahead);
    }
    if (t > this.shownTime) this.shownTime = t;
    return this.shownTime;
  }

  private learnTime(simTime: number): void {
    // Only move the anchor forward; the overlay clock is monotonic.
    if (simTime >= this.anchorSim) {
      this.anchorSim = simTime;
      this.anchorWall = performance.now();
    }
  }

  private onMessage(msg: WorkerToMain): void {
    switch (msg.t) {
      case 'ready':
        this.frames.reset(msg.frameLayout as FrameLayout);
        break;
      case 'frames':
        this.frames.append(msg.buffer, msg.count);
        this.framesDirty = true;
        if (this.frames.count > 0) this.learnTime(this.frames.tEnd(this.frames.count - 1));
        break;
      case 'traces': {
        const hops = this.hops;
        for (const h of msg.hops) hops.push(h);
        if (hops.length > MAX_HOPS) hops.splice(0, hops.length - MAX_HOPS);
        this.learnTime(msg.simTime);
        break;
      }
      case 'log':
        this.pendingLog.push(msg);
        break;
      case 'status':
        this.learnTime(msg.simTime);
        useRunStore.setState({
          simTime: msg.simTime,
          effectiveSpeed: msg.effectiveSpeed,
          eventsPerSec: msg.eventsPerSec,
          replicaStates: msg.replicaStates,
          lagging: msg.lagging,
        });
        break;
      case 'faultApplied':
        useRunStore.setState((s) => ({
          injected: [
            ...s.injected,
            { faultId: msg.faultId, fault: msg.fault, atMs: msg.atMs, clearedAtMs: null },
          ],
        }));
        break;
      case 'faultCleared':
        useRunStore.setState((s) => ({
          injected: s.injected.map((f) =>
            f.faultId === msg.faultId ? { ...f, clearedAtMs: msg.atMs } : f,
          ),
        }));
        break;
      case 'done':
        this.pump();
        useRunStore.setState({
          status: 'done',
          summary: msg.summary,
          simTime: msg.summary.simTimeMs,
        });
        break;
      case 'error':
        useRunStore.setState({ status: 'error', error: msg.message, issues: msg.issues ?? [] });
        break;
    }
  }

  /** Throttled push of frame ticks and log batches into React state. */
  private pump(): void {
    const patch: Partial<ReturnType<typeof useRunStore.getState>> = {};
    if (this.framesDirty) {
      this.framesDirty = false;
      patch.frameTick = this.frames.count;
    }
    if (this.pendingLog.length > 0) {
      const add = this.pendingLog.flatMap((m) => (m.t === 'log' ? m.entries : []));
      this.pendingLog = [];
      const log = [...useRunStore.getState().log, ...add];
      patch.log = log.length > LOG_LIMIT ? log.slice(log.length - LOG_LIMIT) : log;
    }
    if (Object.keys(patch).length > 0) useRunStore.setState(patch);
    this.adjustTracing(false);
  }

  private wantedTraceEvery(rps: number): number {
    const st = useRunStore.getState();
    const speed = st.speed === 'max' ? Math.max(1, st.effectiveSpeed) : st.speed;
    return Math.max(1, Math.round((rps * speed) / this.tracedRootsPerSec));
  }

  /** About once a second, retune trace sampling to ~tracedRootsPerSec new traced roots per real second. */
  private adjustTracing(force: boolean): void {
    const now = performance.now();
    if (!force && now - this.lastTraceAdjust < 1000) return;
    this.lastTraceAdjust = now;
    const f = this.frames;
    if (f.count === 0) return;
    const last = f.count - 1;
    const span = f.span(last);
    const rps = span > 0 ? (f.global(last, 'rootsSent') / span) * 1000 : 0;
    this.setTraceEvery(this.wantedTraceEvery(rps));
  }

  private setTraceEvery(n: number): void {
    if (n === this.traceEvery) return;
    this.traceEvery = n;
    this.send({ t: 'setTraceEvery', n });
  }
}
