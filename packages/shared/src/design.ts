import { z } from 'zod';

// ---------------------------------------------------------------------------
// Units: time in milliseconds (float); rates in requests per second.
// ---------------------------------------------------------------------------

export const STATUSES = [
  'OK',
  'REJECTED',
  'TIMEOUT',
  'UNAVAILABLE',
  'ERROR',
  'CIRCUIT_OPEN',
  'RATE_LIMITED',
] as const;
export const statusSchema = z.enum(STATUSES);
export type Status = z.infer<typeof statusSchema>;

/** Every non-OK status may be retried. */
export const RETRYABLE_STATUSES = STATUSES.filter((s) => s !== 'OK') as Exclude<Status, 'OK'>[];

export const idSchema = z
  .string()
  .min(1)
  .max(32)
  .regex(/^[A-Za-z0-9_-]+$/, 'ids may contain letters, digits, _ and - only');

// ---------------------------------------------------------------------------
// Service-time distributions
// ---------------------------------------------------------------------------

/** Lognormal (mean, p99) is solvable only while p99/mean ≤ e^(z²/2) ≈ 14.97 (z = 2.326348). */
export const LOGNORMAL_MAX_RATIO = 14;

export const distSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('exponential'),
    meanMs: z.number().positive().max(600_000),
  }),
  z.strictObject({
    kind: z.literal('deterministic'),
    valueMs: z.number().min(0).max(600_000),
  }),
  z
    .strictObject({
      kind: z.literal('lognormal'),
      meanMs: z.number().positive().max(600_000),
      p99Ms: z.number().positive().max(600_000),
    })
    .refine((d) => d.p99Ms > d.meanMs && d.p99Ms / d.meanMs <= LOGNORMAL_MAX_RATIO, {
      message: `lognormal needs p99Ms > meanMs and p99Ms/meanMs ≤ ${LOGNORMAL_MAX_RATIO}`,
      path: ['p99Ms'],
    }),
]);
export type Dist = z.infer<typeof distSchema>;

// ---------------------------------------------------------------------------
// Edges
// ---------------------------------------------------------------------------

export const retryPolicySchema = z.strictObject({
  maxAttempts: z.number().int().min(1).max(10),
  backoff: z.enum(['none', 'fixed', 'exponential']),
  baseMs: z.number().min(0).max(60_000),
  maxMs: z.number().min(0).max(120_000),
  jitter: z.enum(['none', 'full', 'equal']),
  retryOn: z
    .array(z.enum(RETRYABLE_STATUSES))
    .max(RETRYABLE_STATUSES.length)
    .refine((a) => new Set(a).size === a.length, 'retryOn must not repeat a status'),
});
export type RetryPolicy = z.infer<typeof retryPolicySchema>;

export const edgeConfigSchema = z.strictObject({
  /** One-way network latency, applied in each direction. */
  latencyMs: z.number().min(0).max(1000),
  /** The caller gives up on an attempt after this long. */
  timeoutMs: z.number().min(1).max(120_000),
  retry: retryPolicySchema,
  /** Service fan-out: fraction of requests that make this call. */
  callProbability: z.number().min(0).max(1),
  /** Service fan-out filter by request kind. */
  appliesTo: z.enum(['all', 'read', 'write']),
});
export type EdgeConfig = z.infer<typeof edgeConfigSchema>;

export const edgeSchema = z.strictObject({
  id: idSchema,
  /** The caller. */
  source: idSchema,
  /** The callee. */
  target: idSchema,
  config: edgeConfigSchema,
});
export type Edge = z.infer<typeof edgeSchema>;

// ---------------------------------------------------------------------------
// Node configs
// ---------------------------------------------------------------------------

export const INSTANCE_TYPES = ['small', 'medium', 'large'] as const;
export type InstanceType = (typeof INSTANCE_TYPES)[number];

/** Max workers per instance type (service) and max connections (database). */
export const WORKER_CAPS = {
  service: { small: 16, medium: 64, large: 256 },
  database: { small: 20, medium: 100, large: 400 },
} as const satisfies Record<string, Record<InstanceType, number>>;

const workers = z.number().int().min(1).max(1_000_000);
const queueCapacity = z.number().int().min(0).max(10_000_000);
const zones = z.union([z.literal(1), z.literal(2), z.literal(3)]);

export const clientConfigSchema = z.strictObject({});

export const loadBalancerConfigSchema = z.strictObject({
  strategy: z.enum(['round_robin', 'random', 'least_outstanding', 'p2c']),
  healthCheck: z.strictObject({
    intervalMs: z.number().min(100).max(60_000),
    unhealthyThreshold: z.number().int().min(1).max(10),
    healthyThreshold: z.number().int().min(1).max(10),
  }),
  maxConnections: z.number().int().min(1).max(1_000_000),
});

export const autoscalingSchema = z.strictObject({
  enabled: z.boolean(),
  min: z.number().int().min(1).max(100),
  max: z.number().int().min(1).max(100),
  targetUtilization: z.number().min(0.05).max(1),
  evaluationIntervalMs: z.number().min(1000).max(600_000),
  provisioningDelayMs: z.number().min(0).max(600_000),
  cooldownMs: z.number().min(0).max(600_000),
});

export const serviceConfigSchema = z.strictObject({
  replicas: z.number().int().min(1).max(100),
  instanceType: z.enum(INSTANCE_TYPES),
  workers,
  queueCapacity,
  concurrency: z.enum(['blocking', 'async']),
  /** Async mode only: cap on calls in service or waiting downstream. */
  maxInFlight: z.number().int().min(1).max(1_000_000),
  serviceTime: distSchema,
  callMode: z.enum(['sequential', 'parallel']),
  deadlinePropagation: z.boolean(),
  zones,
  autoscaling: autoscalingSchema,
});

/** Single instance in zone 0 (no `zones` field, amendment A6). */
export const cacheConfigSchema = z.strictObject({
  capacityKeys: z.number().int().min(1000).max(1_000_000),
  workers,
  queueCapacity,
  hitTime: distSchema,
  prewarm: z.boolean(),
});

export const databaseConfigSchema = z.strictObject({
  instanceType: z.enum(INSTANCE_TYPES),
  /** = connection pool size. */
  workers,
  queueCapacity,
  readTime: distSchema,
  writeTime: distSchema,
  contentionAlpha: z.number().min(0).max(5),
  readReplicas: z.number().int().min(0).max(10),
  readsFromPrimary: z.boolean(),
  failover: z.strictObject({
    enabled: z.boolean(),
    delayMs: z.number().min(0).max(600_000),
  }),
  zones,
});

export const messageQueueConfigSchema = z.strictObject({
  maxBacklog: z.number().int().min(1).max(10_000_000),
  enqueueTime: distSchema,
  /** Concurrent deliveries to the consumer. */
  consumers: z.number().int().min(1).max(10_000),
  maxDeliveries: z.number().int().min(1).max(100),
  redeliveryDelayMs: z.number().min(0).max(600_000),
});

export const rateLimiterConfigSchema = z.strictObject({
  ratePerSec: z.number().positive().max(1_000_000),
  burst: z.number().min(1).max(10_000_000),
});

export const circuitBreakerConfigSchema = z.strictObject({
  failureRateThreshold: z.number().min(0).max(1),
  minimumCalls: z.number().int().min(1).max(100_000),
  windowMs: z.number().min(100).max(600_000),
  openMs: z.number().min(1).max(600_000),
  halfOpenCalls: z.number().int().min(1).max(1000),
});

export type ClientConfig = z.infer<typeof clientConfigSchema>;
export type LoadBalancerConfig = z.infer<typeof loadBalancerConfigSchema>;
export type AutoscalingConfig = z.infer<typeof autoscalingSchema>;
export type ServiceConfig = z.infer<typeof serviceConfigSchema>;
export type CacheConfig = z.infer<typeof cacheConfigSchema>;
export type DatabaseConfig = z.infer<typeof databaseConfigSchema>;
export type MessageQueueConfig = z.infer<typeof messageQueueConfigSchema>;
export type RateLimiterConfig = z.infer<typeof rateLimiterConfigSchema>;
export type CircuitBreakerConfig = z.infer<typeof circuitBreakerConfigSchema>;

// ---------------------------------------------------------------------------
// Nodes
// ---------------------------------------------------------------------------

export const NODE_TYPES = [
  'client',
  'loadBalancer',
  'service',
  'cache',
  'database',
  'messageQueue',
  'rateLimiter',
  'circuitBreaker',
] as const;
export const nodeTypeSchema = z.enum(NODE_TYPES);
export type NodeType = (typeof NODE_TYPES)[number];

const nodeBase = {
  /** nanoid(10). Stable forever: RNG substreams key off it. */
  id: idSchema,
  name: z.string().trim().min(1).max(40),
  position: z.strictObject({ x: z.number(), y: z.number() }),
};

export const nodeSchema = z.discriminatedUnion('type', [
  z.strictObject({ ...nodeBase, type: z.literal('client'), config: clientConfigSchema }),
  z.strictObject({
    ...nodeBase,
    type: z.literal('loadBalancer'),
    config: loadBalancerConfigSchema,
  }),
  z.strictObject({ ...nodeBase, type: z.literal('service'), config: serviceConfigSchema }),
  z.strictObject({ ...nodeBase, type: z.literal('cache'), config: cacheConfigSchema }),
  z.strictObject({ ...nodeBase, type: z.literal('database'), config: databaseConfigSchema }),
  z.strictObject({
    ...nodeBase,
    type: z.literal('messageQueue'),
    config: messageQueueConfigSchema,
  }),
  z.strictObject({ ...nodeBase, type: z.literal('rateLimiter'), config: rateLimiterConfigSchema }),
  z.strictObject({
    ...nodeBase,
    type: z.literal('circuitBreaker'),
    config: circuitBreakerConfigSchema,
  }),
]);
export type DesignNode = z.infer<typeof nodeSchema>;
export type NodeOfType<T extends NodeType> = Extract<DesignNode, { type: T }>;
export type NodeConfigOf<T extends NodeType> = NodeOfType<T>['config'];

// ---------------------------------------------------------------------------
// Design
// ---------------------------------------------------------------------------

export const MAX_NODES = 60;
export const MAX_EDGES = 200;

export const designSchema = z.strictObject({
  schemaVersion: z.literal(1),
  meta: z.strictObject({ title: z.string().trim().min(1).max(80) }),
  nodes: z.array(nodeSchema).max(MAX_NODES),
  edges: z.array(edgeSchema).max(MAX_EDGES),
});
export type Design = z.infer<typeof designSchema>;
