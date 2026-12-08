// Event log and request traces. Observational only: nothing here reads
// RNG streams or schedules events, so turning tracing on or off cannot change a run.
import { STATUSES, type LogCode, type SimLogEntry } from '@brownout/shared';
import type { SimState } from '../model/state';

/** Entries kept between drains; later entries are counted and dropped. */
export const LOG_CAP = 10_000;
/** Hops kept between drains. */
export const TRACE_CAP = 100_000;

export function log(
  sim: SimState,
  level: SimLogEntry['level'],
  code: LogCode,
  message: string,
  nodeId?: string,
  edgeId?: string,
): void {
  if (sim.logs.length >= LOG_CAP) {
    sim.logsDropped++;
    return;
  }
  const entry: SimLogEntry = { t: sim.now, level, code, message };
  if (nodeId !== undefined) entry.nodeId = nodeId;
  if (edgeId !== undefined) entry.edgeId = edgeId;
  sim.logs.push(entry);
}

/** Is this root sampled for tracing? */
export function traced(sim: SimState, rootId: number): boolean {
  return sim.traceEvery > 0 && rootId % sim.traceEvery === 0;
}

export function traceHop(
  sim: SimState,
  rootId: number,
  edgeIndex: number,
  dir: 0 | 1,
  sendT: number,
  arriveT: number,
  status: number,
): void {
  if (sim.traces.length >= TRACE_CAP) {
    sim.tracesDropped++;
    return;
  }
  sim.traces.push({ rootId, edgeIndex, dir, sendT, arriveT, status: STATUSES[status]! });
}
