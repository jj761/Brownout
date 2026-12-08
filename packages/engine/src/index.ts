// Public API of the Brownout simulation engine. Nothing else is exported.
export { createSimulation, runToCompletion, SimLimitError, DEFAULT_MAX_EVENTS } from './simulation';
export { InvalidDesignError } from './model/compile';
export type {
  AdvanceBudget,
  AdvanceResult,
  FaultRecord,
  ReplicaLifecycle,
  ReplicaStateSnapshot,
  SimInput,
  SimLogEntry,
  SimOptions,
  SimStats,
  Simulation,
  TraceHop,
} from './types';
