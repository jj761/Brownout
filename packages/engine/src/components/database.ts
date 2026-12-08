// Database (amendment A7): station 0 is the initial primary, 1..R are read
// replicas. Writes go to the primary; reads round-robin over the read pool.
import type { DatabaseConfig } from '@brownout/shared';
import { KIND_WRITE } from '../core/callPool';
import { EV_FAILOVER_DONE, R_UP } from '../core/constants';
import { log } from '../metrics/observe';
import { schedule } from '../model/station';
import type { NodeRt, Replica, SimState } from '../model/state';

export class DbState {
  primaryIndex = 0;
  rr = 0;
  failoverPending = false;
  readonly readsFromPrimary: boolean;
  readonly failoverEnabled: boolean;
  readonly failoverDelay: number;

  constructor(cfg: DatabaseConfig) {
    this.readsFromPrimary = cfg.readsFromPrimary || cfg.readReplicas === 0;
    this.failoverEnabled = cfg.failover.enabled;
    this.failoverDelay = cfg.failover.delayMs;
  }
}

/**
 * Picks the station for a call. The managed endpoint knows replica health, so reads skip
 * stations that are not UP while any pool member is UP; writes always go to the primary
 * (UNAVAILABLE while it is down, until failover).
 */
export function dbRoute(node: NodeRt, kind: number): number {
  const db = node.db!;
  const reps = node.replicas;
  const primary = db.primaryIndex;
  if (kind === KIND_WRITE || reps.length === 1) return reps[primary]!.id;
  const n = reps.length;
  let fallback = -1;
  for (let i = 0; i < n; i++) {
    const idx = db.rr % n;
    db.rr = (db.rr + 1) % n;
    if (idx === primary && !db.readsFromPrimary) continue;
    if (reps[idx]!.state === R_UP) return reps[idx]!.id;
    if (fallback < 0) fallback = idx;
  }
  return reps[fallback >= 0 ? fallback : primary]!.id;
}

/** Called when a DB station crashes: a crashed primary starts the failover timer. */
export function dbOnCrash(sim: SimState, node: NodeRt, r: Replica): void {
  const db = node.db!;
  if (r.index !== db.primaryIndex || !db.failoverEnabled || db.failoverPending) return;
  db.failoverPending = true;
  schedule(sim, sim.now + db.failoverDelay, EV_FAILOVER_DONE, node.index, 0, 0);
}

/** FAILOVER_DONE: promote the lowest-index UP replica if the primary is still down. */
export function onFailoverDone(sim: SimState, nodeIndex: number): void {
  const node = sim.nodes[nodeIndex]!;
  const db = node.db!;
  db.failoverPending = false;
  const reps = node.replicas;
  if (reps[db.primaryIndex]!.state === R_UP) return; // recovered in time
  for (let i = 0; i < reps.length; i++) {
    if (i !== db.primaryIndex && reps[i]!.state === R_UP) {
      log(
        sim,
        'warn',
        'FAILOVER',
        `${node.name}: replica ${i} promoted to primary (was ${db.primaryIndex})`,
        node.id,
      );
      db.primaryIndex = i;
      return;
    }
  }
  log(sim, 'error', 'FAILOVER', `${node.name}: failover found no healthy replica`, node.id);
}
