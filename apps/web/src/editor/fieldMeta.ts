// Inspector field descriptors per component type and for edges. One
// generic form renders them; the shared zod schemas validate every edit.
import type { NodeType, Status } from '@brownout/shared';

interface Base {
  /** Dotted path inside the config. */
  path: string;
  label: string;
  /** One line on what the setting means. */
  help: string;
  advanced?: boolean;
  /** Shown only when this returns true for the current config. */
  showIf?: (config: Record<string, unknown>) => boolean;
}

export type FieldMeta =
  | (Base & {
      kind: 'number';
      unit?: string;
      integer?: boolean;
      min?: number;
      max?: number;
      step?: number;
      /** Display value = stored value × scale (e.g. 100 to show a fraction as %). */
      scale?: number;
      /** Empty input = undefined (the setting is off). */
      optional?: boolean;
    })
  | (Base & { kind: 'select'; options: readonly { value: string | number; label: string }[] })
  | (Base & { kind: 'toggle' })
  | (Base & { kind: 'dist' })
  | (Base & { kind: 'statuses' });

const ms = { kind: 'number', unit: 'ms', min: 0 } as const;
const int = { kind: 'number', integer: true, min: 0 } as const;
const pct = { kind: 'number', unit: '%', scale: 100, min: 0, max: 100 } as const;
const instance = {
  kind: 'select',
  options: [
    { value: 'small', label: 'small' },
    { value: 'medium', label: 'medium' },
    { value: 'large', label: 'large' },
  ],
} as const;
const zones = {
  kind: 'select',
  options: [
    { value: 1, label: '1 zone' },
    { value: 2, label: '2 zones' },
    { value: 3, label: '3 zones' },
  ],
} as const;

const on = (path: string, value: unknown) => (c: Record<string, unknown>) =>
  path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], c) === value;

export const NODE_FIELDS: Record<NodeType, FieldMeta[]> = {
  client: [],
  loadBalancer: [
    {
      path: 'strategy',
      label: 'Strategy',
      kind: 'select',
      options: [
        { value: 'round_robin', label: 'Round robin' },
        { value: 'random', label: 'Random' },
        { value: 'least_outstanding', label: 'Least outstanding' },
        { value: 'p2c', label: 'Power of two choices' },
      ],
      help: 'How the next replica is picked among healthy ones.',
    },
    {
      path: 'healthCheck.intervalMs',
      label: 'Health check every',
      ...ms,
      min: 100,
      help: 'Probe interval. A probe fails on a crashed or hung replica; a slow one passes.',
    },
    {
      path: 'healthCheck.unhealthyThreshold',
      label: 'Unhealthy after',
      ...int,
      min: 1,
      unit: 'fails',
      help: 'Consecutive failed probes before traffic stops.',
    },
    {
      path: 'healthCheck.healthyThreshold',
      label: 'Healthy after',
      ...int,
      min: 1,
      unit: 'passes',
      help: 'Consecutive passed probes before traffic resumes.',
    },
    {
      path: 'maxConnections',
      label: 'Max connections',
      ...int,
      min: 1,
      advanced: true,
      help: 'Concurrent calls the LB holds; beyond this calls are rejected.',
    },
  ],
  service: [
    {
      path: 'replicas',
      label: 'Replicas',
      ...int,
      min: 1,
      help: 'Identical instances behind the router or load balancer.',
    },
    {
      path: 'instanceType',
      label: 'Instance type',
      ...instance,
      help: 'Sets the price and the worker cap (16 / 64 / 256).',
    },
    {
      path: 'workers',
      label: 'Workers',
      ...int,
      min: 1,
      help: 'Requests one replica can process at the same time.',
    },
    {
      path: 'queueCapacity',
      label: 'Queue capacity',
      ...int,
      help: 'Requests waiting per replica before new ones are rejected.',
    },
    {
      path: 'serviceTime',
      label: 'Service time',
      kind: 'dist',
      help: 'Local work per request, before any downstream calls.',
    },
    {
      path: 'concurrency',
      label: 'Concurrency',
      kind: 'select',
      options: [
        { value: 'blocking', label: 'Blocking (thread per request)' },
        { value: 'async', label: 'Async (event loop)' },
      ],
      help: 'Blocking holds a worker while waiting on downstream calls; async frees it.',
    },
    {
      path: 'maxInFlight',
      label: 'Max in flight',
      ...int,
      min: 1,
      showIf: on('concurrency', 'async'),
      help: 'Async only: requests in service or waiting downstream per replica.',
    },
    {
      path: 'callMode',
      label: 'Downstream calls',
      kind: 'select',
      options: [
        { value: 'sequential', label: 'Sequential' },
        { value: 'parallel', label: 'Parallel' },
      ],
      help: 'Call dependencies one after another (fail fast) or all at once.',
    },
    {
      path: 'deadlinePropagation',
      label: 'Deadline propagation',
      kind: 'toggle',
      help: 'Pass the caller’s deadline down and drop work nobody waits for.',
    },
    { path: 'zones', label: 'Zones', ...zones, help: 'Replica i runs in zone i mod zones.' },
    {
      path: 'autoscaling.enabled',
      label: 'Autoscaling',
      kind: 'toggle',
      help: 'Add or remove replicas to hold the target utilization.',
    },
    {
      path: 'autoscaling.min',
      label: 'Min replicas',
      ...int,
      min: 1,
      showIf: on('autoscaling.enabled', true),
      help: 'Never scale below this.',
    },
    {
      path: 'autoscaling.max',
      label: 'Max replicas',
      ...int,
      min: 1,
      showIf: on('autoscaling.enabled', true),
      help: 'Never scale above this.',
    },
    {
      path: 'autoscaling.targetUtilization',
      label: 'Target utilization',
      ...pct,
      showIf: on('autoscaling.enabled', true),
      help: 'Busy workers / workers the autoscaler aims for.',
    },
    {
      path: 'autoscaling.evaluationIntervalMs',
      label: 'Evaluate every',
      ...ms,
      advanced: true,
      showIf: on('autoscaling.enabled', true),
      help: 'How often utilization is checked.',
    },
    {
      path: 'autoscaling.provisioningDelayMs',
      label: 'Provisioning delay',
      ...ms,
      advanced: true,
      showIf: on('autoscaling.enabled', true),
      help: 'Time before a new replica takes traffic.',
    },
    {
      path: 'autoscaling.cooldownMs',
      label: 'Cooldown',
      ...ms,
      advanced: true,
      showIf: on('autoscaling.enabled', true),
      help: 'Minimum time between scaling actions.',
    },
  ],
  cache: [
    {
      path: 'capacityKeys',
      label: 'Capacity',
      ...int,
      min: 1000,
      unit: 'keys',
      help: 'Keys held; the least recently used is evicted.',
    },
    { path: 'hitTime', label: 'Hit time', kind: 'dist', help: 'Time to answer a hit.' },
    {
      path: 'prewarm',
      label: 'Prewarm',
      kind: 'toggle',
      help: 'Start full with the hottest keys instead of cold.',
    },
    {
      path: 'workers',
      label: 'Workers',
      ...int,
      min: 1,
      advanced: true,
      help: 'Concurrent lookups.',
    },
    {
      path: 'queueCapacity',
      label: 'Queue capacity',
      ...int,
      advanced: true,
      help: 'Lookups waiting before new ones are rejected.',
    },
  ],
  database: [
    {
      path: 'instanceType',
      label: 'Instance type',
      ...instance,
      help: 'Sets the price and the connection cap (20 / 100 / 400).',
    },
    {
      path: 'workers',
      label: 'Connections',
      ...int,
      min: 1,
      help: 'Queries running at once per station (pool size).',
    },
    {
      path: 'queueCapacity',
      label: 'Queue capacity',
      ...int,
      help: 'Queries waiting before new ones are rejected.',
    },
    {
      path: 'readTime',
      label: 'Read time',
      kind: 'dist',
      help: 'Time of one read query on an idle database.',
    },
    {
      path: 'writeTime',
      label: 'Write time',
      kind: 'dist',
      help: 'Time of one write query on an idle database.',
    },
    {
      path: 'readReplicas',
      label: 'Read replicas',
      ...int,
      help: 'Extra stations that serve reads.',
    },
    {
      path: 'readsFromPrimary',
      label: 'Reads from primary',
      kind: 'toggle',
      help: 'Include the primary in the read pool.',
    },
    {
      path: 'failover.enabled',
      label: 'Failover',
      kind: 'toggle',
      help: 'Promote a replica when the primary crashes.',
    },
    {
      path: 'failover.delayMs',
      label: 'Failover delay',
      ...ms,
      showIf: on('failover.enabled', true),
      help: 'Time from primary crash to promotion.',
    },
    { path: 'zones', label: 'Zones', ...zones, help: 'Station i runs in zone i mod zones.' },
    {
      path: 'contentionAlpha',
      label: 'Contention α',
      kind: 'number',
      min: 0,
      max: 5,
      step: 0.1,
      advanced: true,
      help: 'Query time × (1 + α·u²) at utilization u.',
    },
  ],
  messageQueue: [
    {
      path: 'maxBacklog',
      label: 'Max backlog',
      ...int,
      min: 1,
      unit: 'msgs',
      help: 'Messages stored before producers are rejected.',
    },
    {
      path: 'consumers',
      label: 'Consumers',
      ...int,
      min: 1,
      help: 'Deliveries in progress at once.',
    },
    {
      path: 'maxDeliveries',
      label: 'Max deliveries',
      ...int,
      min: 1,
      help: 'Attempts before a message is dead-lettered.',
    },
    {
      path: 'redeliveryDelayMs',
      label: 'Redelivery delay',
      ...ms,
      help: 'Wait before a failed message goes back on the queue.',
    },
    {
      path: 'enqueueTime',
      label: 'Enqueue time',
      kind: 'dist',
      advanced: true,
      help: 'Time to store a message and ack the producer.',
    },
  ],
  rateLimiter: [
    {
      path: 'ratePerSec',
      label: 'Rate',
      kind: 'number',
      min: 0,
      unit: 'req/s',
      help: 'Sustained calls allowed per second.',
    },
    {
      path: 'burst',
      label: 'Burst',
      kind: 'number',
      min: 1,
      unit: 'req',
      help: 'Bucket size: calls allowed at once after a quiet period.',
    },
  ],
  circuitBreaker: [
    {
      path: 'failureRateThreshold',
      label: 'Open at failure rate',
      ...pct,
      help: 'Failure share in the window that opens the breaker.',
    },
    {
      path: 'minimumCalls',
      label: 'Minimum calls',
      ...int,
      min: 1,
      help: 'Calls in the window before the rate counts.',
    },
    {
      path: 'windowMs',
      label: 'Window',
      ...ms,
      min: 100,
      help: 'Rolling window of recent outcomes.',
    },
    {
      path: 'openMs',
      label: 'Open for',
      ...ms,
      min: 1,
      help: 'Time it fails fast before sending trial calls.',
    },
    {
      path: 'halfOpenCalls',
      label: 'Trial calls',
      ...int,
      min: 1,
      help: 'Successful trials needed to close again.',
    },
  ],
};

export const EDGE_FIELDS: FieldMeta[] = [
  {
    path: 'latencyMs',
    label: 'Latency',
    ...ms,
    step: 0.1,
    help: 'One-way network delay, applied in each direction.',
  },
  {
    path: 'timeoutMs',
    label: 'Timeout',
    ...ms,
    min: 1,
    help: 'The caller gives up on an attempt after this long.',
  },
  {
    path: 'retry.maxAttempts',
    label: 'Max attempts',
    ...int,
    min: 1,
    help: 'Including the first try. 1 = no retries.',
  },
  {
    path: 'retry.backoff',
    label: 'Backoff',
    kind: 'select',
    options: [
      { value: 'none', label: 'None' },
      { value: 'fixed', label: 'Fixed' },
      { value: 'exponential', label: 'Exponential' },
    ],
    showIf: (c) => (c.retry as { maxAttempts: number }).maxAttempts > 1,
    help: 'Wait before retrying.',
  },
  {
    path: 'retry.baseMs',
    label: 'Base delay',
    ...ms,
    showIf: (c) => (c.retry as { backoff: string }).backoff !== 'none',
    help: 'Fixed delay, or the first exponential delay.',
  },
  {
    path: 'retry.maxMs',
    label: 'Max delay',
    ...ms,
    showIf: on('retry.backoff', 'exponential'),
    help: 'Cap on the exponential delay.',
  },
  {
    path: 'retry.jitter',
    label: 'Jitter',
    kind: 'select',
    options: [
      { value: 'none', label: 'None' },
      { value: 'full', label: 'Full (0 – d)' },
      { value: 'equal', label: 'Equal (d/2 – d)' },
    ],
    showIf: (c) => (c.retry as { backoff: string }).backoff !== 'none',
    help: 'Randomizes the delay so retries do not arrive in waves.',
  },
  {
    path: 'retry.retryOn',
    label: 'Retry on',
    kind: 'statuses',
    showIf: (c) => (c.retry as { maxAttempts: number }).maxAttempts > 1,
    help: 'Failure statuses worth retrying.',
  },
  {
    path: 'callProbability',
    label: 'Call probability',
    ...pct,
    advanced: true,
    help: 'Share of requests that make this call (service fan-out).',
  },
  {
    path: 'appliesTo',
    label: 'Applies to',
    kind: 'select',
    options: [
      { value: 'all', label: 'All requests' },
      { value: 'read', label: 'Reads only' },
      { value: 'write', label: 'Writes only' },
    ],
    advanced: true,
    help: 'Which request kinds make this call (service fan-out).',
  },
];

export const STATUS_LABELS: Record<Exclude<Status, 'OK'>, string> = {
  REJECTED: 'Rejected',
  TIMEOUT: 'Timeout',
  UNAVAILABLE: 'Unavailable',
  ERROR: 'Error',
  CIRCUIT_OPEN: 'Circuit open',
  RATE_LIMITED: 'Rate limited',
};
