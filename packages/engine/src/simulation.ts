import type {
  EncodedFrames,
  Fault,
  FaultRecord,
  ReplicaLifecycle,
  ReplicaStateSnapshot,
  RunSummary,
  SimLogEntry,
  TraceHop,
} from '@brownout/shared';
import { onAutoscaleEval, onReplicaReady } from './components/autoscaling';
import { onSourceNext } from './components/client';
import { onFailoverDone } from './components/database';
import { onHealthCheck } from './components/loadBalancer';
import { onQueueRedeliver } from './components/messageQueue';
import {
  EV_ARRIVAL,
  EV_AUTOSCALE_EVAL,
  EV_FAILOVER_DONE,
  EV_FRAME_FLUSH,
  EV_HEALTH_CHECK,
  EV_QUEUE_REDELIVER,
  EV_REPLICA_READY,
  EV_RESPONSE,
  EV_RETRY_SEND,
  EV_SERVICE_DONE,
  EV_SOURCE_NEXT,
  EV_TIMELINE_TICK,
  EV_TIMEOUT,
  R_DOWN,
  R_DRAINING,
  R_PROVISIONING,
  R_REMOVED,
} from './core/constants';
import {
  buildSummary,
  drainFrames,
  finalizeMetrics,
  onFrameFlush,
  onTimelineTick,
} from './metrics/collector';
import { onResponse, onRetrySend, onTimeout } from './model/calls';
import { compile } from './model/compile';
import { applyNextFault, clearFault, faultRecords, injectFault } from './model/faults';
import { onArrival, onServiceDone } from './model/station';
import type { SimHooks, SimState } from './model/state';
import type { AdvanceBudget, AdvanceResult, SimInput, SimStats, Simulation } from './types';

export class SimLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SimLimitError';
  }
}

export const DEFAULT_MAX_EVENTS = 300_000_000;
/** How many events between wall-clock checks. */
const WALL_CHECK_MASK = 1023;

function dispatch(sim: SimState, type: number, a: number, b: number, c: number): void {
  switch (type) {
    case EV_SOURCE_NEXT:
      onSourceNext(sim);
      break;
    case EV_ARRIVAL:
      onArrival(sim, a);
      break;
    case EV_SERVICE_DONE:
      onServiceDone(sim, a, b);
      break;
    case EV_RESPONSE:
      onResponse(sim, a, c);
      break;
    case EV_TIMEOUT:
      onTimeout(sim, a, b);
      break;
    case EV_RETRY_SEND:
      onRetrySend(sim, a, b);
      break;
    case EV_HEALTH_CHECK:
      onHealthCheck(sim, a, b);
      break;
    case EV_AUTOSCALE_EVAL:
      onAutoscaleEval(sim, a, b);
      break;
    case EV_REPLICA_READY:
      onReplicaReady(sim, a, b);
      break;
    case EV_FAILOVER_DONE:
      onFailoverDone(sim, a);
      break;
    case EV_QUEUE_REDELIVER:
      onQueueRedeliver(sim, a, b);
      break;
    case EV_FRAME_FLUSH:
      onFrameFlush(sim, a);
      break;
    case EV_TIMELINE_TICK:
      onTimelineTick(sim, a);
      break;
    default:
      throw new Error(`unknown event type ${type}`);
  }
}

/**
 * Processes events with time ≤ target, interleaving fault-timeline actions (amendment A3:
 * an action at t runs after every event at ≤ t and before any event after t).
 * Chunking invariance: stopping between events and moving `now` forward without an event
 * changes no state, so any split of [0, T] into advanceTo calls yields the same run.
 */
function advance(sim: SimState, target: number, budget: AdvanceBudget | undefined): AdvanceResult {
  if (sim.finished) return { reachedTarget: true, eventsProcessed: 0, finished: true };
  const end = Math.min(target, sim.duration);
  const maxEvents = budget?.maxEvents ?? Infinity;
  const clock = budget?.now;
  const maxWall = budget?.maxWallMs ?? Infinity;
  const wallStart = clock !== undefined ? clock() : 0;
  const q = sim.q;
  const faults = sim.faults;

  let processed = 0;
  let paused = false;
  for (;;) {
    const nt = q.peekTime();
    if (faults.next < nt) {
      if (faults.next > end) break;
      applyNextFault(sim);
      continue;
    }
    if (nt > end) break;
    if (processed >= maxEvents) {
      paused = true;
      break;
    }
    if (
      clock !== undefined &&
      (processed & WALL_CHECK_MASK) === WALL_CHECK_MASK &&
      clock() - wallStart >= maxWall
    ) {
      paused = true;
      break;
    }
    q.pop();
    sim.now = q.t;
    dispatch(sim, q.ty, q.ea, q.eb, q.ec);
    processed++;
  }
  sim.eventsProcessed += processed;

  if (!paused) {
    if (end > sim.now) sim.now = end;
    if (end >= sim.duration) {
      finalizeMetrics(sim);
      sim.finished = true;
    }
  }
  return { reachedTarget: !paused, eventsProcessed: processed, finished: sim.finished };
}

function lifecycle(state: number): ReplicaLifecycle {
  switch (state) {
    case R_DOWN:
      return 'down';
    case R_PROVISIONING:
      return 'provisioning';
    case R_DRAINING:
      return 'draining';
    default:
      return 'up';
  }
}

class SimulationImpl implements Simulation {
  constructor(private readonly sim: SimState) {}

  now(): number {
    return this.sim.now;
  }

  isFinished(): boolean {
    return this.sim.finished;
  }

  advanceTo(simTimeMs: number, budget?: AdvanceBudget): AdvanceResult {
    return advance(this.sim, simTimeMs, budget);
  }

  inject(fault: Fault, durationMs?: number): { id: number; atMs: number } {
    return injectFault(this.sim, fault, durationMs);
  }

  clearFault(ref: number | Fault): number | null {
    return clearFault(this.sim, ref);
  }

  faults(): FaultRecord[] {
    return faultRecords(this.sim);
  }

  setTraceEvery(n: number): void {
    this.sim.traceEvery = Math.max(0, Math.floor(n));
  }

  drainFrames(): EncodedFrames {
    return drainFrames(this.sim);
  }

  drainTraces(): TraceHop[] {
    const out = this.sim.traces;
    this.sim.traces = [];
    return out;
  }

  drainLog(): SimLogEntry[] {
    const out = this.sim.logs;
    this.sim.logs = [];
    return out;
  }

  replicaStates(): ReplicaStateSnapshot {
    return {
      nodes: this.sim.nodes.map((node) => ({
        id: node.id,
        replicas: node.replicas
          .filter((r) => r.state !== R_REMOVED)
          .map((r) => ({
            state: lifecycle(r.state),
            hung: r.hung,
            slow: r.slowMult > 1,
            zone: r.zone,
            busy: r.busy,
            queueLen: r.queue.length,
            arrivals: r.arrivals,
          })),
      })),
    };
  }

  summary(): RunSummary {
    return buildSummary(this.sim);
  }

  stats(): SimStats {
    const sim = this.sim;
    return {
      eventsProcessed: sim.eventsProcessed,
      eventsPending: sim.q.size,
      tracesDropped: sim.tracesDropped,
      logsDropped: sim.logsDropped,
    };
  }
}

/** @param hooks internal test hooks (observational only). */
export function createSimulation(input: SimInput, hooks?: SimHooks): Simulation {
  return new SimulationImpl(compile(input, hooks));
}

/** Runs to the end and returns the final summary. Throws SimLimitError past maxEvents. */
export function runToCompletion(input: SimInput, opts?: { maxEvents?: number }): RunSummary {
  const sim = createSimulation(input);
  const maxEvents = opts?.maxEvents ?? DEFAULT_MAX_EVENTS;
  const r = sim.advanceTo(input.scenario.durationMs, { maxEvents });
  if (!r.finished) {
    throw new SimLimitError(`simulation exceeded ${maxEvents} events before finishing`);
  }
  return sim.summary();
}
