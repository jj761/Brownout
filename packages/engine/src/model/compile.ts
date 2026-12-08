// Design + Scenario → runtime SimState (indexes, replicas, streams, configs).
import {
  NODE_TYPES,
  frameSize,
  hasErrors,
  validateDesign,
  type DesignNode,
  type Issue,
} from '@brownout/shared';
import {
  EV_ARRIVAL,
  EV_AUTOSCALE_EVAL,
  EV_FRAME_FLUSH,
  EV_HEALTH_CHECK,
  EV_RESPONSE,
  EV_SOURCE_NEXT,
  EV_TIMELINE_TICK,
  EV_TIMEOUT,
  R_REMOVED,
  T_CLIENT,
} from '../core/constants';
import { ZipfSampler, compileDist, type CompiledDist } from '../core/distributions';
import { RngFactory } from '../core/rng';
import { AutoscaleState, recomputeCost } from '../components/autoscaling';
import { CacheState, cachePrewarm } from '../components/cache';
import { CbState } from '../components/circuitBreaker';
import { DbState } from '../components/database';
import { LbState } from '../components/loadBalancer';
import { MqState } from '../components/messageQueue';
import { RlState } from '../components/rateLimiter';
import { defaultFrameInterval } from '../metrics/collector';
import { ArrivalProcess } from '../traffic/arrivals';
import { buildTimeline } from './faults';
import { schedule } from './station';
import { EdgeRt, NodeRt, Replica, SimState, type SimHooks } from './state';
import type { SimInput } from '../types';

export class InvalidDesignError extends Error {
  constructor(readonly issues: Issue[]) {
    super(
      `Design has errors: ${issues
        .filter((i) => i.severity === 'error')
        .map((i) => i.code)
        .join(', ')}`,
    );
    this.name = 'InvalidDesignError';
  }
}

/** Fixed processing time of the pass-through components. */
const LB_TIME = compileDist({ kind: 'deterministic', valueMs: 0.1 });
const PASS_TIME = compileDist({ kind: 'deterministic', valueMs: 0.05 });
/** "Effectively unbounded" worker count. */
const UNBOUNDED = 1_000_000;

export function addReplica(sim: SimState, node: NodeRt, zone: number): Replica {
  const r = new Replica(sim.replicas.length, node.index, node.replicas.length, zone);
  r.last = sim.now;
  sim.replicas.push(r);
  node.replicas.push(r);
  return r;
}

/** A pass-through station: async, no queue, fixed processing time. */
function passThrough(node: NodeRt, workers: number, dist: CompiledDist): void {
  node.workers = workers;
  node.maxInFlight = workers;
  node.isAsync = true;
  node.queueCap = 0;
  node.dist = dist;
  node.propagates = true;
}

function buildNode(sim: SimState, n: DesignNode, index: number, rng: RngFactory): NodeRt {
  const node = new NodeRt(index, n.id, n.name, NODE_TYPES.indexOf(n.type));
  if (n.type !== 'client') {
    node.serviceStream = rng.stream(`node:${n.id}:service`);
    node.faultStream = rng.stream(`node:${n.id}:fault`);
  }
  sim.nodes.push(node);
  switch (n.type) {
    case 'client':
      break;
    case 'loadBalancer':
      passThrough(node, n.config.maxConnections, LB_TIME);
      node.lb = new LbState(n.config, rng.stream(`node:${n.id}:route`));
      addReplica(sim, node, -1); // regional (amendment A6)
      break;
    case 'rateLimiter':
      passThrough(node, UNBOUNDED, PASS_TIME);
      node.maxInFlight = Infinity;
      node.rl = new RlState(n.config);
      addReplica(sim, node, -1);
      break;
    case 'circuitBreaker':
      passThrough(node, UNBOUNDED, PASS_TIME);
      node.maxInFlight = Infinity;
      node.cb = new CbState(n.config);
      addReplica(sim, node, -1);
      break;
    case 'service': {
      const cfg = n.config;
      node.workers = cfg.workers;
      node.queueCap = cfg.queueCapacity;
      node.isAsync = cfg.concurrency === 'async';
      node.maxInFlight = node.isAsync ? cfg.maxInFlight : Infinity;
      node.deadlineProp = cfg.deadlinePropagation;
      node.propagates = cfg.deadlinePropagation;
      node.isParallel = cfg.callMode === 'parallel';
      node.dist = compileDist(cfg.serviceTime);
      node.zones = cfg.zones;
      // Autoscaled services get every slot up front (extra ones REMOVED) so replica
      // indexes are stable and faults can name any of them.
      const slots = cfg.autoscaling.enabled
        ? Math.max(cfg.replicas, cfg.autoscaling.max)
        : cfg.replicas;
      for (let r = 0; r < slots; r++) {
        const rep = addReplica(sim, node, r % cfg.zones);
        if (r >= cfg.replicas) rep.state = R_REMOVED;
      }
      if (cfg.autoscaling.enabled) node.autoscale = new AutoscaleState(cfg.autoscaling);
      break;
    }
    case 'cache': {
      const cfg = n.config;
      node.workers = cfg.workers;
      node.queueCap = cfg.queueCapacity;
      node.isAsync = true; // misses wait on the origin without holding a worker
      node.dist = compileDist(cfg.hitTime);
      node.propagates = true;
      node.cache = new CacheState(cfg.capacityKeys, sim.scenario.traffic.keyspace.size);
      addReplica(sim, node, 0);
      break;
    }
    case 'database': {
      const cfg = n.config;
      node.workers = cfg.workers;
      node.queueCap = cfg.queueCapacity;
      node.dist = compileDist(cfg.readTime);
      node.writeDist = compileDist(cfg.writeTime);
      node.contention = cfg.contentionAlpha;
      node.zones = cfg.zones;
      node.db = new DbState(cfg);
      for (let i = 0; i <= cfg.readReplicas; i++) addReplica(sim, node, i % cfg.zones);
      break;
    }
    case 'messageQueue': {
      const cfg = n.config;
      node.workers = UNBOUNDED;
      node.queueCap = 0;
      node.dist = compileDist(cfg.enqueueTime);
      node.mq = new MqState(cfg);
      addReplica(sim, node, 0);
      break;
    }
  }
  return node;
}

export function compile(input: SimInput, hooks: SimHooks = {}): SimState {
  const { design, scenario, seed } = input;
  const issues = validateDesign(design, scenario);
  if (hasErrors(issues)) throw new InvalidDesignError(issues);

  const sim = new SimState(design, scenario, seed, scenario.durationMs, scenario.warmupMs, hooks);
  const rng = new RngFactory(seed);

  design.nodes.forEach((n, i) => {
    sim.nodeIndex.set(n.id, i);
    const node = buildNode(sim, n, i, rng);
    if (node.type === T_CLIENT) sim.clientNode = i;
  });

  design.edges.forEach((e, i) => {
    sim.edgeIndex.set(e.id, i);
    const edge = new EdgeRt(
      i,
      e.id,
      sim.nodeIndex.get(e.source)!,
      sim.nodeIndex.get(e.target)!,
      e.config,
      rng.stream(`edge:${e.id}:retry`),
      rng.stream(`edge:${e.id}:fanout`),
    );
    edge.laneArrival = sim.q.addLane(EV_ARRIVAL);
    edge.laneResponse = sim.q.addLane(EV_RESPONSE);
    edge.laneTimeout = sim.q.addLane(EV_TIMEOUT);
    sim.edges.push(edge);
    sim.nodes[edge.source]!.outEdges.push(i);
  });
  sim.clientEdge = sim.nodes[sim.clientNode]!.outEdges[0]!;

  // Traffic.
  const traffic = scenario.traffic;
  sim.arrivals = new ArrivalProcess(traffic.shape, rng.stream('traffic.arrivals'), sim.duration);
  sim.mixStream = rng.stream('traffic.mix');
  sim.keyStream = rng.stream('traffic.keys');
  sim.zipf = new ZipfSampler(traffic.keyspace.size, traffic.keyspace.zipfExponent);
  sim.readRatio = traffic.readRatio;
  design.nodes.forEach((n, i) => {
    if (n.type === 'cache' && n.config.prewarm) {
      cachePrewarm(sim.nodes[i]!.cache!);
    }
  });

  sim.faults = buildTimeline(sim);
  recomputeCost(sim);

  // Frames.
  const opts = input.options ?? {};
  sim.collectFrames = opts.collectFrames ?? true;
  sim.frameInterval = opts.frameIntervalMs ?? defaultFrameInterval(sim.duration);
  if (!(sim.frameInterval > 0)) throw new RangeError('frameIntervalMs must be positive');
  sim.frameSize = frameSize(design.nodes.length, design.edges.length);
  sim.traceEvery = Math.max(0, Math.floor(opts.traceEvery ?? 0));

  // Initial events (fixed order: their seq numbers are part of the deterministic run).
  if (sim.frameInterval < sim.duration) schedule(sim, sim.frameInterval, EV_FRAME_FLUSH, 1, 0, 0);
  if (1000 < sim.duration) schedule(sim, 1000, EV_TIMELINE_TICK, 1, 0, 0);
  const first = sim.arrivals.next(0);
  if (first !== Infinity) schedule(sim, first, EV_SOURCE_NEXT, 0, 0, 0);
  for (const node of sim.nodes) {
    if (node.lb !== null) schedule(sim, node.lb.interval, EV_HEALTH_CHECK, node.index, 1, 0);
    if (node.autoscale !== null) {
      schedule(sim, node.autoscale.interval, EV_AUTOSCALE_EVAL, node.index, 1, 0);
    }
  }
  return sim;
}
