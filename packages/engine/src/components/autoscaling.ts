// Service autoscaling and replica lifecycle, plus cost tracking
// (amendment A13: every non-removed replica is billed).
import { nodeHourlyCost, type AutoscalingConfig } from '@brownout/shared';
import {
  EV_AUTOSCALE_EVAL,
  EV_REPLICA_READY,
  R_DOWN,
  R_DRAINING,
  R_PROVISIONING,
  R_REMOVED,
  R_UP,
} from '../core/constants';
import { log } from '../metrics/observe';
import { addReplica } from '../model/compile';
import { schedule, touch } from '../model/station';
import type { NodeRt, Replica, SimState } from '../model/state';

export class AutoscaleState {
  readonly min: number;
  readonly max: number;
  readonly target: number;
  readonly interval: number;
  readonly delay: number;
  readonly cooldown: number;
  lastScaleT = -Infinity;

  constructor(cfg: AutoscalingConfig) {
    this.min = cfg.min;
    this.max = cfg.max;
    this.target = cfg.targetUtilization;
    this.interval = cfg.evaluationIntervalMs;
    this.delay = cfg.provisioningDelayMs;
    this.cooldown = cfg.cooldownMs;
  }
}

function billed(node: NodeRt): number {
  let n = 0;
  for (const r of node.replicas) if (r.state !== R_REMOVED) n++;
  return n;
}

/** Recomputes the cost rate after the billed replica count changed. */
export function recomputeCost(sim: SimState): void {
  let rate = 0;
  sim.design.nodes.forEach((n, i) => {
    rate += nodeHourlyCost(n, billed(sim.nodes[i]!));
  });
  sim.cost.set(sim.now, sim.warmup, rate);
}

/** A draining replica is removed once it holds no calls. */
export function maybeRemoveReplica(sim: SimState, r: Replica): void {
  if (r.state !== R_DRAINING || r.inFlight > 0 || r.queue.length > 0) return;
  touch(sim, r);
  r.state = R_REMOVED;
  sim.topologyVersion++;
  recomputeCost(sim);
}

/** AUTOSCALE_EVAL k. */
export function onAutoscaleEval(sim: SimState, nodeIndex: number, k: number): void {
  const node = sim.nodes[nodeIndex]!;
  const as = node.autoscale!;
  let up = 0;
  let provisioning = 0;
  let busyArea = 0;
  for (const r of node.replicas) {
    touch(sim, r);
    if (r.state === R_UP) {
      up++;
      busyArea += r.aBusy;
    } else if (r.state === R_PROVISIONING) {
      provisioning++;
    }
    r.aBusy = 0;
  }
  const util = up > 0 ? busyArea / (node.workers * as.interval * up) : 0;
  // The epsilon keeps float noise from adding a replica when util is exactly at target.
  const raw = Math.ceil((up * util) / as.target - 1e-9);
  const desired = Math.min(as.max, Math.max(as.min, raw));
  if (sim.now - as.lastScaleT >= as.cooldown) {
    if (desired > up + provisioning) scaleUp(sim, node, as, desired - up - provisioning, util);
    else if (desired < up) scaleDown(sim, node, as, up - desired, util);
  }
  schedule(sim, (k + 1) * as.interval, EV_AUTOSCALE_EVAL, nodeIndex, k + 1, 0);
}

function scaleUp(sim: SimState, node: NodeRt, as: AutoscaleState, n: number, util: number): void {
  let added = 0;
  for (let i = 0; i < node.replicas.length && added < n; i++) {
    const r = node.replicas[i]!;
    if (r.state !== R_REMOVED) continue;
    provision(sim, node, r, as);
    added++;
  }
  // Slots beyond the precreated ones (only if the config allows more than were created).
  while (added < n && node.replicas.length < as.max) {
    const r = addReplica(sim, node, node.replicas.length % node.zones);
    provision(sim, node, r, as);
    added++;
  }
  if (added === 0) return;
  as.lastScaleT = sim.now;
  sim.topologyVersion++;
  recomputeCost(sim);
  log(
    sim,
    'info',
    'SCALE_UP',
    `${node.name}: +${added} replica(s) at ${(util * 100).toFixed(0)}% utilization`,
    node.id,
  );
}

function provision(sim: SimState, node: NodeRt, r: Replica, as: AutoscaleState): void {
  r.epoch++;
  r.state = R_PROVISIONING;
  r.zone = r.index % node.zones;
  r.last = sim.now;
  r.aBusy = 0;
  schedule(sim, sim.now + as.delay, EV_REPLICA_READY, r.id, r.epoch, 0);
}

function scaleDown(sim: SimState, node: NodeRt, as: AutoscaleState, n: number, util: number): void {
  let drained = 0;
  for (let i = node.replicas.length - 1; i >= 0 && drained < n; i--) {
    const r = node.replicas[i]!;
    if (r.state !== R_UP) continue;
    touch(sim, r);
    r.state = R_DRAINING;
    drained++;
    maybeRemoveReplica(sim, r);
  }
  if (drained === 0) return;
  as.lastScaleT = sim.now;
  sim.topologyVersion++;
  log(
    sim,
    'info',
    'SCALE_DOWN',
    `${node.name}: -${drained} replica(s) at ${(util * 100).toFixed(0)}% utilization`,
    node.id,
  );
}

/** REPLICA_READY: a provisioned replica joins (DOWN if a fault covers it meanwhile). */
export function onReplicaReady(sim: SimState, replicaId: number, epoch: number): void {
  const r = sim.replicas[replicaId]!;
  if (r.epoch !== epoch || r.state !== R_PROVISIONING) return;
  const node = sim.nodes[r.node]!;
  touch(sim, r);
  r.state = r.downCount > 0 ? R_DOWN : R_UP;
  sim.topologyVersion++;
  log(sim, 'info', 'REPLICA_READY', `${node.name} replica ${r.index} is ready`, node.id);
}
