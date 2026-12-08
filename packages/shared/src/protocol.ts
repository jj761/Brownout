// Messages between the UI thread and the simulation Web Worker.
import type { Design } from './design';
import type { FrameLayout } from './frames';
import type { Fault, Scenario } from './scenario';
import type { ReplicaStateSnapshot, SimLogEntry, TraceHop } from './simTypes';
import type { RunSummary } from './summary';
import type { Issue } from './validateDesign';

/** Sim-time speed multiplier, or as fast as possible. */
export type SimSpeed = number | 'max';

export type MainToWorker =
  | { t: 'init'; design: Design; scenario: Scenario; seed: string }
  | { t: 'play'; speed: SimSpeed }
  | { t: 'pause' }
  | { t: 'step'; simMs: number }
  | { t: 'setSpeed'; speed: SimSpeed }
  | { t: 'inject'; fault: Fault; durationMs?: number }
  | { t: 'clearFault'; faultId: number }
  /** Live-overlay sampling (observational only). */
  | { t: 'setTraceEvery'; n: number }
  | { t: 'dispose' };

export type WorkerToMain =
  | { t: 'ready'; frameLayout: FrameLayout }
  /** `buffer` is transferred, not copied. */
  | { t: 'frames'; buffer: Float64Array; count: number; frameSize: number }
  /** `simTime` is the worker's sim time when the batch was posted. */
  | { t: 'traces'; hops: TraceHop[]; simTime: number }
  | { t: 'log'; entries: SimLogEntry[] }
  | {
      t: 'status';
      simTime: number;
      effectiveSpeed: number;
      eventsPerSec: number;
      replicaStates: ReplicaStateSnapshot;
      lagging: boolean;
    }
  /** Authoritative timeline time of a live injection (amendment A3). */
  | { t: 'faultApplied'; faultId: number; fault: Fault; atMs: number }
  | { t: 'faultCleared'; faultId: number; atMs: number }
  | { t: 'done'; summary: RunSummary }
  | { t: 'error'; message: string; issues?: Issue[] };
