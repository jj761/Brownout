// The simulation loop that runs inside the Web Worker. It has no direct
// dependency on the worker global, so tests can drive it with a fake host and clock.
import { createSimulation, type Simulation } from '@brownout/engine';
import {
  designSchema,
  frameLayout,
  hasErrors,
  scenarioSchema,
  validateDesign,
  type MainToWorker,
  type SimLogEntry,
  type SimSpeed,
  type TraceHop,
  type WorkerToMain,
} from '@brownout/shared';

export interface RunnerHost {
  post(msg: WorkerToMain, transfer?: Transferable[]): void;
  /** Wall clock in ms. */
  now(): number;
  /** Calls `tick()` again: at once (delayMs = 0, a self-posted message) or after a delay. */
  schedule(delayMs: number): void;
}

/** Wall-clock budget of one advance slice. */
export const SLICE_MS = 10;
/** Frames, traces and log entries are posted at most this often. */
export const POST_INTERVAL_MS = 16;
/** Status messages (sim time, speed, replica states) are posted this often. */
export const STATUS_INTERVAL_MS = 250;
/** How far (in wall ms) the sim-time target may run ahead of the sim when it lags. */
const MAX_LEAD_WALL_MS = 100;
/** Ticks that miss their target in a row before the run reports lagging. */
const LAG_TICKS = 3;
/** Speed is measured over windows of about this many wall ms. */
const MEASURE_MS = 500;
/** On schedule at a finite speed: wait this long before the next tick instead of spinning. */
const IDLE_WAIT_MS = 4;

export class SimRunner {
  private sim: Simulation | null = null;
  private playing = false;
  private speed: SimSpeed = 1;
  private target = 0;
  private lastWall = 0;
  private misses = 0;
  private lagging = false;
  private tickPending = false;
  private traceEvery = 0;
  private doneSent = false;

  private frameChunks: Float64Array[] = [];
  private frameCount = 0;
  private frameSize = 0;
  private hops: TraceHop[] = [];
  private logs: SimLogEntry[] = [];
  private lastPost = -Infinity;
  private lastStatus = -Infinity;

  private rateWall = 0;
  private rateSim = 0;
  private rateEvents = 0;
  private effectiveSpeed = 0;
  private eventsPerSec = 0;

  constructor(private readonly host: RunnerHost) {}

  handle(msg: MainToWorker): void {
    try {
      switch (msg.t) {
        case 'init':
          this.init(msg.design, msg.scenario, msg.seed);
          break;
        case 'play':
          this.play(msg.speed);
          break;
        case 'pause':
          this.pause();
          break;
        case 'setSpeed':
          this.speed = msg.speed;
          this.anchor();
          break;
        case 'step':
          this.step(msg.simMs);
          break;
        case 'inject':
          this.inject(msg);
          break;
        case 'clearFault':
          this.clearFault(msg.faultId);
          break;
        case 'setTraceEvery':
          this.traceEvery = Math.max(0, Math.floor(msg.n));
          this.sim?.setTraceEvery(this.traceEvery);
          break;
        case 'dispose':
          this.playing = false;
          this.sim = null;
          break;
      }
    } catch (err) {
      this.playing = false;
      this.host.post({ t: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  }

  private init(design: unknown, scenario: unknown, seed: string): void {
    this.playing = false;
    this.sim = null;
    this.resetBatches();
    const d = designSchema.safeParse(design);
    const s = scenarioSchema.safeParse(scenario);
    if (!d.success || !s.success) {
      this.host.post({ t: 'error', message: 'The design or scenario is not valid.' });
      return;
    }
    const issues = validateDesign(d.data, s.data);
    if (hasErrors(issues)) {
      this.host.post({ t: 'error', message: 'The design has errors.', issues });
      return;
    }
    this.sim = createSimulation({
      design: d.data,
      scenario: s.data,
      seed,
      options: { traceEvery: this.traceEvery },
    });
    this.doneSent = false;
    this.effectiveSpeed = 0;
    this.eventsPerSec = 0;
    this.host.post({
      t: 'ready',
      frameLayout: frameLayout(d.data.nodes.length, d.data.edges.length),
    });
    this.postStatus(this.host.now());
  }

  private resetBatches(): void {
    this.frameChunks = [];
    this.frameCount = 0;
    this.hops = [];
    this.logs = [];
    this.misses = 0;
    this.lagging = false;
  }

  /** Restarts the sim-time target and speed measurement from the current position. */
  private anchor(): void {
    const wall = this.host.now();
    this.lastWall = wall;
    this.target = this.sim?.now() ?? 0;
    this.misses = 0;
    this.lagging = false;
    this.rateWall = wall;
    this.rateSim = this.target;
    this.rateEvents = this.sim?.stats().eventsProcessed ?? 0;
  }

  private play(speed: SimSpeed): void {
    if (this.sim === null || this.sim.isFinished()) return;
    this.speed = speed;
    this.playing = true;
    this.anchor();
    this.kick(0);
  }

  private pause(): void {
    this.playing = false;
    this.effectiveSpeed = 0;
    if (this.sim === null) return;
    this.drain();
    this.flush(true);
    this.postStatus(this.host.now());
  }

  private step(simMs: number): void {
    const sim = this.sim;
    if (sim === null || sim.isFinished()) return;
    this.playing = false;
    const goal = sim.now() + simMs;
    for (;;) {
      const res = sim.advanceTo(goal, { maxWallMs: 50, now: () => this.host.now() });
      this.drain();
      if (res.reachedTarget || res.finished) break;
    }
    this.effectiveSpeed = 0;
    if (sim.isFinished()) this.finish();
    else {
      this.flush(true);
      this.postStatus(this.host.now());
    }
  }

  private inject(msg: Extract<MainToWorker, { t: 'inject' }>): void {
    const sim = this.sim;
    if (sim === null || sim.isFinished()) return;
    const { id, atMs } = sim.inject(msg.fault, msg.durationMs);
    this.host.post({ t: 'faultApplied', faultId: id, fault: msg.fault, atMs });
    this.drain();
    this.flush(true);
    this.postStatus(this.host.now());
  }

  private clearFault(faultId: number): void {
    const sim = this.sim;
    if (sim === null || sim.isFinished()) return;
    const atMs = sim.clearFault(faultId);
    if (atMs === null) return;
    this.host.post({ t: 'faultCleared', faultId, atMs });
    this.drain();
    this.flush(true);
    this.postStatus(this.host.now());
  }

  private kick(delayMs: number): void {
    if (this.tickPending) return;
    this.tickPending = true;
    this.host.schedule(delayMs);
  }

  /** One slice of the play loop. */
  tick(): void {
    this.tickPending = false;
    const sim = this.sim;
    if (sim === null || !this.playing) return;
    const wall = this.host.now();
    const dt = Math.max(0, wall - this.lastWall);
    this.lastWall = wall;
    const budget = { maxWallMs: SLICE_MS, now: () => this.host.now() };
    let onSchedule = false;
    let finished: boolean;
    if (this.speed === 'max') {
      finished = sim.advanceTo(Infinity, budget).finished;
    } else {
      const lead = sim.now() + MAX_LEAD_WALL_MS * this.speed;
      this.target = Math.min(this.target + dt * this.speed, lead);
      const res = sim.advanceTo(this.target, budget);
      finished = res.finished;
      onSchedule = res.reachedTarget;
      this.misses = res.reachedTarget ? 0 : this.misses + 1;
      this.lagging = this.misses >= LAG_TICKS;
    }
    this.drain();
    const after = this.host.now();
    this.measure(after);
    if (finished) {
      this.finish();
      return;
    }
    this.flush(false);
    if (after - this.lastStatus >= STATUS_INTERVAL_MS) this.postStatus(after);
    this.kick(onSchedule ? IDLE_WAIT_MS : 0);
  }

  private measure(wall: number): void {
    const elapsed = wall - this.rateWall;
    if (elapsed < MEASURE_MS || this.sim === null) return;
    const simNow = this.sim.now();
    const events = this.sim.stats().eventsProcessed;
    this.effectiveSpeed = (simNow - this.rateSim) / elapsed;
    this.eventsPerSec = ((events - this.rateEvents) / elapsed) * 1000;
    this.rateWall = wall;
    this.rateSim = simNow;
    this.rateEvents = events;
  }

  private finish(): void {
    const sim = this.sim;
    this.playing = false;
    if (sim === null || this.doneSent) return;
    this.doneSent = true;
    this.drain();
    this.flush(true);
    this.effectiveSpeed = 0;
    this.postStatus(this.host.now());
    this.host.post({ t: 'done', summary: sim.summary() });
  }

  private drain(): void {
    const sim = this.sim;
    if (sim === null) return;
    const f = sim.drainFrames();
    if (f.count > 0) {
      this.frameChunks.push(f.buffer.subarray(0, f.count * f.frameSize));
      this.frameCount += f.count;
      this.frameSize = f.frameSize;
    }
    const hops = sim.drainTraces();
    if (hops.length > 0) this.hops.push(...hops);
    const logs = sim.drainLog();
    if (logs.length > 0) this.logs.push(...logs);
  }

  /** Posts batched frames, traces and log entries (at most every POST_INTERVAL_MS). */
  private flush(force: boolean): void {
    const wall = this.host.now();
    if (!force && wall - this.lastPost < POST_INTERVAL_MS) return;
    this.lastPost = wall;
    if (this.frameCount > 0) {
      const buffer = new Float64Array(this.frameCount * this.frameSize);
      let o = 0;
      for (const chunk of this.frameChunks) {
        buffer.set(chunk, o);
        o += chunk.length;
      }
      this.host.post({ t: 'frames', buffer, count: this.frameCount, frameSize: this.frameSize }, [
        buffer.buffer,
      ]);
      this.frameChunks = [];
      this.frameCount = 0;
    }
    if (this.hops.length > 0) {
      this.host.post({ t: 'traces', hops: this.hops, simTime: this.sim?.now() ?? 0 });
      this.hops = [];
    }
    if (this.logs.length > 0) {
      this.host.post({ t: 'log', entries: this.logs });
      this.logs = [];
    }
  }

  private postStatus(wall: number): void {
    const sim = this.sim;
    if (sim === null) return;
    this.lastStatus = wall;
    this.host.post({
      t: 'status',
      simTime: sim.now(),
      effectiveSpeed: this.playing ? this.effectiveSpeed : 0,
      eventsPerSec: this.playing ? this.eventsPerSec : 0,
      replicaStates: sim.replicaStates(),
      lagging: this.playing && this.lagging,
    });
  }
}
