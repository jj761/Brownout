// Reactive state of the current run, updated at 4–10 Hz by SimController. Per-frame data
// (frames, trace hops) is not here: it lives in the controller's non-reactive stores.
import type {
  Fault,
  Issue,
  ReplicaStateSnapshot,
  RunSummary,
  SimLogEntry,
  SimSpeed,
} from '@brownout/shared';
import { create } from 'zustand';

export type RunStatus = 'idle' | 'paused' | 'playing' | 'done' | 'error';

export interface InjectedFault {
  faultId: number;
  fault: Fault;
  /** Authoritative sim time the fault started (amendment A3). */
  atMs: number;
  clearedAtMs: number | null;
}

/** Log entries kept in the UI. */
export const LOG_LIMIT = 2000;

export const SPEEDS: SimSpeed[] = [0.25, 0.5, 1, 2, 5, 10, 25, 50, 'max'];

export interface RunState {
  status: RunStatus;
  speed: SimSpeed;
  seed: string;
  simTime: number;
  durationMs: number;
  effectiveSpeed: number;
  eventsPerSec: number;
  lagging: boolean;
  replicaStates: ReplicaStateSnapshot | null;
  /** Frames received so far; bumps (throttled) whenever new frames arrive. */
  frameTick: number;
  log: SimLogEntry[];
  summary: RunSummary | null;
  error: string | null;
  issues: Issue[];
  injected: InjectedFault[];
  /** Scrub position (ms) after the run is done; null = follow the live edge. */
  viewTime: number | null;
}

export const initialRunState = (): Omit<RunState, 'speed' | 'seed'> => ({
  status: 'idle',
  simTime: 0,
  durationMs: 0,
  effectiveSpeed: 0,
  eventsPerSec: 0,
  lagging: false,
  replicaStates: null,
  frameTick: 0,
  log: [],
  summary: null,
  error: null,
  issues: [],
  injected: [],
  viewTime: null,
});

export const useRunStore = create<RunState>(() => ({
  ...initialRunState(),
  speed: 1,
  seed: 'demo',
}));
