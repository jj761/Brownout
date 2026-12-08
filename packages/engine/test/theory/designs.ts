// Station designs for queueing-theory validation: client → service with zero
// latency, no retries, the maximum timeout and an effectively infinite queue.
import {
  defaultEdgeConfig,
  makeNode,
  type Design,
  type Dist,
  type Scenario,
  type ServiceConfig,
} from '@brownout/shared';

export interface StationSpec {
  rps: number;
  workers: number;
  serviceTime: Dist;
  queueCapacity?: number;
  durationMs?: number;
  warmupMs?: number;
}

export function stationDesign(spec: StationSpec): Design {
  const client = makeNode('client', 'client', 'client');
  const svc = makeNode('service', 'svc', 'station');
  const cfg = svc.config as ServiceConfig;
  cfg.replicas = 1;
  cfg.workers = spec.workers;
  cfg.instanceType = spec.workers > 64 ? 'large' : spec.workers > 16 ? 'medium' : 'small';
  cfg.queueCapacity = spec.queueCapacity ?? 10_000_000;
  cfg.serviceTime = spec.serviceTime;
  const edge = defaultEdgeConfig();
  edge.latencyMs = 0;
  edge.timeoutMs = 120_000;
  return {
    schemaVersion: 1,
    meta: { title: 'station' },
    nodes: [client, svc],
    edges: [{ id: 'e1', source: 'client', target: 'svc', config: edge }],
  };
}

export function stationScenario(spec: StationSpec): Scenario {
  return {
    durationMs: spec.durationMs ?? 200_000,
    warmupMs: spec.warmupMs ?? 20_000,
    traffic: {
      shape: { kind: 'constant', rps: spec.rps },
      readRatio: 1,
      keyspace: { size: 1, zipfExponent: 0 },
    },
    faults: [],
  };
}
