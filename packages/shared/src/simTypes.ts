// Types produced by the engine and consumed by the worker protocol and the UI.
import type { Status } from './design';
import type { Fault } from './scenario';

/** One hop of a traced root request. Observational only. */
export interface TraceHop {
  rootId: number;
  edgeIndex: number;
  /** 0 = request, 1 = response. */
  dir: 0 | 1;
  sendT: number;
  arriveT: number;
  status: Status;
}

export const LOG_CODES = [
  'FAULT_START',
  'FAULT_END',
  'LB_MARK_UNHEALTHY',
  'LB_MARK_HEALTHY',
  'CB_OPEN',
  'CB_HALF_OPEN',
  'CB_CLOSED',
  'SCALE_UP',
  'SCALE_DOWN',
  'REPLICA_READY',
  'FAILOVER',
  'QUEUE_BACKLOG_FULL',
] as const;
export type LogCode = (typeof LOG_CODES)[number];

export interface SimLogEntry {
  t: number;
  level: 'info' | 'warn' | 'error';
  code: LogCode;
  message: string;
  nodeId?: string;
  edgeId?: string;
}

export type ReplicaLifecycle = 'up' | 'down' | 'provisioning' | 'draining';

export interface ReplicaStateSnapshot {
  nodes: {
    id: string;
    replicas: {
      state: ReplicaLifecycle;
      hung: boolean;
      slow: boolean;
      zone: number;
      busy: number;
      queueLen: number;
      /** Calls that have arrived at this replica since the start of the run. */
      arrivals: number;
    }[];
  }[];
}

/** A fault on the run's timeline: from the scenario, or injected live (amendment A3). */
export interface FaultRecord {
  /** Scenario faults are 0..n-1 in scenario order; live injections follow. */
  id: number;
  source: 'scenario' | 'live';
  fault: Fault;
  startMs: number;
  /** null = until the end of the run (or until cleared). */
  endMs: number | null;
}
