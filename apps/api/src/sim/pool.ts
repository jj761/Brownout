// A fixed-size pool of worker threads that run simulations to completion. Each run has a
// wall-clock limit; a worker that exceeds it (or dies) is replaced, so one bad design
// cannot stall verification.
import { Worker } from 'node:worker_threads';
import { DEFAULT_MAX_EVENTS, type SimInput } from '@brownout/engine';
import type { RunSummary } from '@brownout/shared';
import type { SimReply, SimRequest } from './protocol';

export class SimTimeoutError extends Error {
  constructor(ms: number) {
    super(`simulation exceeded the ${ms} ms time limit`);
    this.name = 'SimTimeoutError';
  }
}

export class SimCancelledError extends Error {
  constructor() {
    super('simulation cancelled');
    this.name = 'SimCancelledError';
  }
}

/** The run failed inside the worker (event limit, crash, out of memory). */
export class SimRunError extends Error {
  constructor(name: string, message: string) {
    super(message);
    this.name = name;
  }
}

export interface SimPoolOptions {
  size: number;
  wallTimeoutMs: number;
  maxEvents?: number;
  maxOldGenerationSizeMb?: number;
}

interface Task {
  id: number;
  input: SimInput;
  resolve: (s: RunSummary) => void;
  reject: (e: Error) => void;
}

interface Slot {
  worker: Worker;
  ready: boolean;
  task: Task | null;
  timer: NodeJS.Timeout | null;
}

// From source (dev, tests) the worker is a .ts file loaded through tsx; once built, tsup
// bundles this module into dist/index.js and the worker sits at dist/sim/simWorker.js.
const fromSource = import.meta.url.endsWith('.ts');
const WORKER_URL = fromSource
  ? new URL('./simWorker.ts', import.meta.url)
  : new URL('./sim/simWorker.js', import.meta.url);
const EXEC_ARGV = fromSource ? ['--import', 'tsx'] : [];

export class SimPool {
  private readonly slots: Slot[] = [];
  private readonly queue: Task[] = [];
  private nextId = 1;
  private closed = false;

  constructor(private readonly opts: SimPoolOptions) {
    for (let i = 0; i < opts.size; i++) this.slots.push(this.spawn());
  }

  get size(): number {
    return this.slots.length;
  }

  /** Runs `input` on the next free worker. Aborting `signal` drops or kills the run. */
  run(input: SimInput, opts: { signal?: AbortSignal } = {}): Promise<RunSummary> {
    const { signal } = opts;
    if (this.closed) return Promise.reject(new Error('simulation pool is closed'));
    if (signal?.aborted) return Promise.reject(new SimCancelledError());
    return new Promise((resolve, reject) => {
      const onAbort = () => this.cancel(task);
      const settle = () => signal?.removeEventListener('abort', onAbort);
      const task: Task = {
        id: this.nextId++,
        input,
        resolve: (s) => (settle(), resolve(s)),
        reject: (e) => (settle(), reject(e)),
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.queue.push(task);
      this.dispatch();
    });
  }

  private cancel(task: Task): void {
    const queued = this.queue.indexOf(task);
    if (queued >= 0) {
      this.queue.splice(queued, 1);
      task.reject(new SimCancelledError());
      return;
    }
    const slot = this.slots.find((s) => s.task === task);
    if (slot) this.replace(slot, new SimCancelledError());
  }

  async close(): Promise<void> {
    this.closed = true;
    const closedError = new Error('simulation pool is closed');
    for (const t of this.queue.splice(0)) t.reject(closedError);
    await Promise.all(
      this.slots.map(async (slot) => {
        this.clearTimer(slot);
        slot.task?.reject(closedError);
        slot.task = null;
        await slot.worker.terminate();
      }),
    );
  }

  private spawn(): Slot {
    const worker = new Worker(WORKER_URL, {
      execArgv: EXEC_ARGV,
      resourceLimits: { maxOldGenerationSizeMb: this.opts.maxOldGenerationSizeMb ?? 768 },
    });
    const slot: Slot = { worker, ready: false, task: null, timer: null };
    worker.on('message', (reply: SimReply) => {
      if ('ready' in reply) {
        slot.ready = true;
        this.dispatch();
        return;
      }
      const task = slot.task;
      if (!task || task.id !== reply.id) return;
      this.clearTimer(slot);
      slot.task = null;
      if (reply.ok) task.resolve(reply.summary);
      else task.reject(new SimRunError(reply.error.name, reply.error.message));
      this.dispatch();
    });
    worker.on('error', (err) => this.replace(slot, new SimRunError(err.name, err.message)));
    worker.on('exit', (code) => {
      if (!this.closed) this.replace(slot, new SimRunError('WorkerExit', `exited with ${code}`));
    });
    return slot;
  }

  /** Fails the slot's task (if any) and puts a fresh worker in its place. */
  private replace(slot: Slot, err: Error): void {
    const i = this.slots.indexOf(slot);
    if (i < 0) return;
    this.clearTimer(slot);
    const task = slot.task;
    slot.task = null;
    slot.worker.removeAllListeners();
    slot.worker.on('error', () => {});
    void slot.worker.terminate();
    task?.reject(err);
    if (this.closed) return;
    this.slots[i] = this.spawn();
    this.dispatch();
  }

  private dispatch(): void {
    for (const slot of this.slots) {
      if (!slot.ready || slot.task) continue;
      const task = this.queue.shift();
      if (!task) return;
      slot.task = task;
      slot.timer = setTimeout(
        () => this.replace(slot, new SimTimeoutError(this.opts.wallTimeoutMs)),
        this.opts.wallTimeoutMs,
      );
      const msg: SimRequest = {
        id: task.id,
        input: task.input,
        maxEvents: this.opts.maxEvents ?? DEFAULT_MAX_EVENTS,
      };
      slot.worker.postMessage(msg);
    }
  }

  private clearTimer(slot: Slot): void {
    if (slot.timer) clearTimeout(slot.timer);
    slot.timer = null;
  }
}
