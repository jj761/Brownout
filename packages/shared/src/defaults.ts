import type { DesignNode, EdgeConfig, NodeConfigOf, NodeType } from './design';
import type { Scenario } from './scenario';

/** Default config per component type. Always returns a fresh copy. */
export function defaultConfig<T extends NodeType>(type: T): NodeConfigOf<T> {
  return structuredClone(DEFAULT_CONFIGS[type]) as NodeConfigOf<T>;
}

export const DEFAULT_CONFIGS: { [T in NodeType]: NodeConfigOf<T> } = {
  client: {},
  loadBalancer: {
    strategy: 'round_robin',
    healthCheck: { intervalMs: 5000, unhealthyThreshold: 2, healthyThreshold: 2 },
    maxConnections: 50_000,
  },
  service: {
    replicas: 2,
    instanceType: 'small',
    workers: 8,
    queueCapacity: 100,
    concurrency: 'blocking',
    maxInFlight: 256,
    serviceTime: { kind: 'lognormal', meanMs: 5, p99Ms: 25 },
    callMode: 'sequential',
    deadlinePropagation: false,
    zones: 1,
    autoscaling: {
      enabled: false,
      min: 2,
      max: 20,
      targetUtilization: 0.6,
      evaluationIntervalMs: 10_000,
      provisioningDelayMs: 30_000,
      cooldownMs: 30_000,
    },
  },
  cache: {
    capacityKeys: 10_000,
    workers: 1000,
    queueCapacity: 1000,
    hitTime: { kind: 'lognormal', meanMs: 0.5, p99Ms: 2 },
    prewarm: false,
  },
  database: {
    instanceType: 'small',
    workers: 20,
    queueCapacity: 200,
    readTime: { kind: 'lognormal', meanMs: 4, p99Ms: 20 },
    writeTime: { kind: 'lognormal', meanMs: 10, p99Ms: 50 },
    contentionAlpha: 1,
    readReplicas: 0,
    readsFromPrimary: true,
    failover: { enabled: false, delayMs: 30_000 },
    zones: 1,
  },
  messageQueue: {
    maxBacklog: 100_000,
    enqueueTime: { kind: 'deterministic', valueMs: 1 },
    consumers: 10,
    maxDeliveries: 3,
    redeliveryDelayMs: 1000,
  },
  rateLimiter: { ratePerSec: 1000, burst: 2000 },
  circuitBreaker: {
    failureRateThreshold: 0.5,
    minimumCalls: 20,
    windowMs: 10_000,
    openMs: 5000,
    halfOpenCalls: 5,
  },
};

export function defaultEdgeConfig(): EdgeConfig {
  return {
    latencyMs: 1,
    timeoutMs: 10_000,
    retry: {
      maxAttempts: 1,
      backoff: 'none',
      baseMs: 100,
      maxMs: 5000,
      jitter: 'none',
      retryOn: ['TIMEOUT', 'UNAVAILABLE', 'REJECTED', 'ERROR'],
    },
    callProbability: 1,
    appliesTo: 'all',
  };
}

/** The client's outgoing edge gets a 5 s timeout by default. */
export const CLIENT_EDGE_TIMEOUT_MS = 5000;

export function defaultScenario(): Scenario {
  return {
    durationMs: 60_000,
    warmupMs: 5000,
    traffic: {
      shape: { kind: 'constant', rps: 100 },
      readRatio: 0.9,
      keyspace: { size: 100_000, zipfExponent: 0.99 },
    },
    faults: [],
  };
}

/** Builds a node of `type` with its default config. */
export function makeNode<T extends NodeType>(
  type: T,
  id: string,
  name: string,
  position = { x: 0, y: 0 },
): DesignNode {
  return { id, name, type, position, config: defaultConfig(type) } as DesignNode;
}
