import type {
  Design,
  EncodedFrames,
  Fault,
  FaultRecord,
  ReplicaStateSnapshot,
  RunSummary,
  Scenario,
  SimLogEntry,
  TraceHop,
} from '@brownout/shared';

export type {
  FaultRecord,
  ReplicaLifecycle,
  ReplicaStateSnapshot,
  SimLogEntry,
  TraceHop,
} from '@brownout/shared';

export interface SimOptions {
  /** Sim-time length of one metric frame. Default: amendment A17 (100 ms for runs ≤ 300 s). */
  frameIntervalMs?: number;
  /** Trace every Nth root for the live overlay. 0 = off (default). Observational only. */
  traceEvery?: number;
  /** Produce metric frames (default true). Server verification turns this off (A18). */
  collectFrames?: boolean;
}

export interface SimInput {
  /** Must pass `validateDesign` with no errors (checked again on creation). */
  design: Design;
  scenario: Scenario;
  seed: string;
  options?: SimOptions;
}

export interface AdvanceBudget {
  maxEvents?: number;
  /** Wall-clock budget. Only decides where to pause between events; never affects results. */
  maxWallMs?: number;
  now?: () => number;
}

export interface AdvanceResult {
  reachedTarget: boolean;
  eventsProcessed: number;
  finished: boolean;
}

export interface Simulation {
  /** Current sim time (ms). */
  now(): number;
  /** True once sim time reached durationMs and every event up to it was processed. */
  isFinished(): boolean;
  /** Processes every event with time ≤ simTimeMs (clamped to the duration), within budget. */
  advanceTo(simTimeMs: number, budget?: AdvanceBudget): AdvanceResult;
  /**
   * Live chaos (amendment A3): the fault starts at now(), after every event at ≤ now().
   * Returns its id and authoritative start time. Throws for unknown nodes/edges/replicas.
   */
  inject(fault: Fault, durationMs?: number): { id: number; atMs: number };
  /** Ends an active fault (by id, or the earliest active equal fault). Returns the end time. */
  clearFault(ref: number | Fault): number | null;
  /** Every fault on the timeline: scheduled ones first, then live injections. */
  faults(): FaultRecord[];
  setTraceEvery(n: number): void;
  drainFrames(): EncodedFrames;
  drainTraces(): TraceHop[];
  drainLog(): SimLogEntry[];
  replicaStates(): ReplicaStateSnapshot;
  /** Valid at any time; final when finished. */
  summary(): RunSummary;
  stats(): SimStats;
}

export interface SimStats {
  eventsProcessed: number;
  eventsPending: number;
  /** Trace hops dropped because more than TRACE_CAP piled up between drains. */
  tracesDropped: number;
  /** Log entries dropped because more than LOG_CAP piled up between drains. */
  logsDropped: number;
}
