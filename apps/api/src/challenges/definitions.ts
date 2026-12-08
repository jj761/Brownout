// The built-in challenges. Server-only: reference designs must never reach the browser.
// Hidden seeds are not here; they are derived from a secret when the challenges are seeded.
import {
  applyPhysics,
  DEFAULT_PHYSICS,
  defaultEdgeConfig,
  defaultScenario,
  DesignBuilder,
  CLIENT_EDGE_TIMEOUT_MS,
  type ChallengePhysics,
  type ChallengeRules,
  type Design,
  type EdgeConfig,
  type NodeType,
  type Scenario,
} from '@brownout/shared';

export interface ChallengeDefinition {
  slug: string;
  title: string;
  difficulty: 1 | 2 | 3 | 4;
  sortOrder: number;
  descriptionMd: string;
  scenario: Scenario;
  rules: ChallengeRules;
  /** The naive design a player starts from. It must fail. */
  starter: Design;
  /** A passing design that proves the challenge is solvable. */
  reference: Design;
}

const CORE: NodeType[] = ['loadBalancer', 'service', 'cache', 'database'];

function clientEdge(patch: Partial<EdgeConfig> = {}): EdgeConfig {
  return { ...defaultEdgeConfig(), timeoutMs: CLIENT_EDGE_TIMEOUT_MS, ...patch };
}

function scenario(patch: Partial<Scenario> & Pick<Scenario, 'traffic'>): Scenario {
  return { ...defaultScenario(), ...patch };
}

/** Builds a design whose client edge and physics match the challenge rules. */
function design(
  title: string,
  rules: ChallengeRules,
  build: (b: DesignBuilder) => DesignBuilder,
): Design {
  const b = new DesignBuilder(title).add('client', 'client', {}, { name: 'Users' });
  const d = build(b).build();
  for (const e of d.edges) if (e.source === 'client') e.config = structuredClone(rules.clientEdge);
  return applyPhysics(d, rules.physics);
}

function rules(
  allowedComponents: NodeType[],
  opts: { physics?: Partial<ChallengePhysics>; clientEdge?: EdgeConfig; drain?: boolean } = {},
): ChallengeRules {
  return {
    allowedComponents,
    physics: { ...DEFAULT_PHYSICS, ...opts.physics },
    clientEdge: opts.clientEdge ?? clientEdge(),
    requireDrainedQueues: opts.drain ?? false,
  };
}

// ---------------------------------------------------------------------------

function firstContact(): ChallengeDefinition {
  const r = rules(CORE);
  return {
    slug: 'first-contact',
    title: 'First Contact',
    difficulty: 1,
    sortOrder: 1,
    descriptionMd: [
      'Your first real traffic: a steady **2,000 requests per second**, 90% of them reads.',
      '',
      'The starter design is one small API in front of one small database. It cannot keep up.',
      'Make it fast and reliable without overspending.',
      '',
      '**Goals:** p99 latency under 100 ms, fewer than 0.1% errors, within budget.',
    ].join('\n'),
    scenario: scenario({
      durationMs: 60_000,
      warmupMs: 10_000,
      traffic: {
        shape: { kind: 'constant', rps: 2000 },
        readRatio: 0.9,
        keyspace: { size: 100_000, zipfExponent: 0.99 },
      },
      slos: { p99Ms: 100, maxErrorRate: 0.001 },
      budgetPerHour: 0.32,
    }),
    rules: r,
    starter: design('First Contact', r, (b) =>
      b
        .add('loadBalancer', 'lb', {}, { name: 'Load balancer' })
        .add('service', 'api', { replicas: 2, workers: 8 }, { name: 'API' })
        .add('database', 'db', {}, { name: 'Database' })
        .connect('client', 'lb')
        .connect('lb', 'api')
        .connect('api', 'db'),
    ),
    reference: design('First Contact', r, (b) =>
      b
        .add('loadBalancer', 'lb', {}, { name: 'Load balancer' })
        .add('service', 'api', { replicas: 3, workers: 16, queueCapacity: 500 }, { name: 'API' })
        .add('cache', 'cache', { capacityKeys: 10_000, prewarm: true }, { name: 'Cache' })
        .add('database', 'db', {}, { name: 'Database' })
        .connect('client', 'lb')
        .connect('lb', 'api')
        .connect('api', 'cache')
        .connect('cache', 'db'),
    ),
  };
}

function flashSale(): ChallengeDefinition {
  const r = rules(CORE);
  return {
    slug: 'flash-sale',
    title: 'Flash Sale',
    difficulty: 2,
    sortOrder: 2,
    descriptionMd: [
      'A sale goes live at 25 s. Traffic climbs from **2,000 to 20,000 requests per second**',
      'in five seconds and stays there for 15 seconds. 95% of requests are reads of popular',
      'products.',
      '',
      'New servers take 30 seconds to start, so autoscaling alone reacts too late.',
      '',
      '**Goals:** p99 latency under 250 ms, fewer than 0.5% errors, within budget.',
    ].join('\n'),
    scenario: scenario({
      durationMs: 60_000,
      warmupMs: 10_000,
      traffic: {
        shape: {
          kind: 'spike',
          baseRps: 2000,
          peakRps: 20_000,
          startMs: 25_000,
          rampMs: 5000,
          holdMs: 15_000,
        },
        readRatio: 0.95,
        keyspace: { size: 100_000, zipfExponent: 1.1 },
      },
      slos: { p99Ms: 250, maxErrorRate: 0.005 },
      budgetPerHour: 1.33,
    }),
    rules: r,
    starter: design('Flash Sale', r, (b) =>
      b
        .add('loadBalancer', 'lb', {}, { name: 'Load balancer' })
        .add('service', 'api', { replicas: 3, workers: 16 }, { name: 'API' })
        .add('database', 'db', { instanceType: 'medium', workers: 100 }, { name: 'Database' })
        .connect('client', 'lb')
        .connect('lb', 'api')
        .connect('api', 'db'),
    ),
    reference: design('Flash Sale', r, (b) =>
      b
        .add('loadBalancer', 'lb', {}, { name: 'Load balancer' })
        .add(
          'service',
          'api',
          {
            replicas: 4,
            instanceType: 'medium',
            workers: 64,
            queueCapacity: 2000,
          },
          { name: 'API' },
        )
        .add('cache', 'cache', { capacityKeys: 20_000, prewarm: true }, { name: 'Cache' })
        .add('database', 'db', { instanceType: 'medium', workers: 100 }, { name: 'Database' })
        .connect('client', 'lb')
        .connect('lb', 'api')
        .connect('api', 'cache')
        .connect('cache', 'db'),
    ),
  };
}

function zoneDown(): ChallengeDefinition {
  const r = rules(CORE, { physics: { failoverDelayMs: 5000 } });
  return {
    slug: 'zone-down',
    title: 'Zone Down',
    difficulty: 3,
    sortOrder: 3,
    descriptionMd: [
      'A steady **5,000 requests per second**. At 30 s, **zone 0 goes dark** and stays down',
      'for the rest of the run: every server and database in it is gone.',
      '',
      'Load balancers are regional and survive. Caches and message queues live in zone 0.',
      'Database failover takes 5 seconds once it is enabled.',
      '',
      '**Goals:** fewer than 1% errors over the whole run, within budget.',
    ].join('\n'),
    scenario: scenario({
      durationMs: 90_000,
      warmupMs: 10_000,
      traffic: {
        shape: { kind: 'constant', rps: 5000 },
        readRatio: 0.9,
        keyspace: { size: 100_000, zipfExponent: 0.99 },
      },
      faults: [{ atMs: 30_000, fault: { kind: 'zoneOutage', zone: 0 } }],
      slos: { maxErrorRate: 0.01 },
      budgetPerHour: 1.9,
    }),
    rules: r,
    starter: design('Zone Down', r, (b) =>
      b
        .add('loadBalancer', 'lb', {}, { name: 'Load balancer' })
        .add('service', 'api', { replicas: 6, workers: 16 }, { name: 'API' })
        .add('database', 'db', { instanceType: 'medium', workers: 100 }, { name: 'Database' })
        .connect('client', 'lb')
        .connect('lb', 'api')
        .connect('api', 'db'),
    ),
    reference: design('Zone Down', r, (b) =>
      b
        .add(
          'loadBalancer',
          'lb',
          { healthCheck: { intervalMs: 1000, unhealthyThreshold: 1, healthyThreshold: 2 } },
          { name: 'Load balancer' },
        )
        .add(
          'service',
          'api',
          {
            replicas: 9,
            workers: 16,
            queueCapacity: 500,
            zones: 3,
            concurrency: 'async',
            maxInFlight: 1000,
          },
          { name: 'API' },
        )
        .add(
          'database',
          'db',
          {
            instanceType: 'medium',
            workers: 100,
            queueCapacity: 1000,
            readReplicas: 2,
            readsFromPrimary: false,
            zones: 3,
            failover: { enabled: true },
          },
          { name: 'Database' },
        )
        .connect('client', 'lb')
        .connect('lb', 'api', {
          retry: { maxAttempts: 3, backoff: 'none', jitter: 'none' },
        })
        .connect('api', 'db', {
          timeoutMs: 1000,
          retry: {
            maxAttempts: 4,
            backoff: 'exponential',
            baseMs: 1000,
            maxMs: 4000,
            jitter: 'none',
          },
        }),
    ),
  };
}

function retryStormSurvivor(): ChallengeDefinition {
  const r = rules([...CORE, 'circuitBreaker', 'rateLimiter'], {
    physics: { dbContentionAlpha: 0.5 },
    clientEdge: clientEdge({
      timeoutMs: 1000,
      retry: { ...defaultEdgeConfig().retry, maxAttempts: 3, backoff: 'none', jitter: 'none' },
    }),
  });
  const api = { replicas: 2, workers: 16, queueCapacity: 2500 } as const;
  const db = { instanceType: 'medium', workers: 100, queueCapacity: 1000 } as const;
  return {
    slug: 'retry-storm-survivor',
    title: 'Retry Storm Survivor',
    difficulty: 3,
    sortOrder: 4,
    descriptionMd: [
      'The mobile app retries every failed request **3 times, immediately**, and gives up',
      'after 1 second. You cannot change the app.',
      '',
      'At 20 s the database slows down **4×** for 10 seconds. The starter design never',
      'recovers: retries pile up faster than it can work them off.',
      '',
      '**Goals:** at least 97% of requests succeed over the whole run, within budget.',
    ].join('\n'),
    scenario: scenario({
      durationMs: 90_000,
      warmupMs: 10_000,
      traffic: {
        shape: { kind: 'constant', rps: 2350 },
        readRatio: 0.9,
        keyspace: { size: 100_000, zipfExponent: 0.99 },
      },
      faults: [
        {
          atMs: 20_000,
          durationMs: 10_000,
          fault: { kind: 'slow', nodeId: 'db', replica: 'all', multiplier: 4 },
        },
      ],
      slos: { minSuccessRatio: 0.97 },
      budgetPerHour: 0.61,
    }),
    rules: r,
    starter: design('Retry Storm Survivor', r, (b) =>
      b
        .add('loadBalancer', 'lb', {}, { name: 'Load balancer' })
        .add('service', 'api', api, { name: 'API' })
        .add('database', 'db', db, { name: 'Database' })
        .connect('client', 'lb')
        .connect('lb', 'api')
        .connect('api', 'db'),
    ),
    reference: design('Retry Storm Survivor', r, (b) =>
      b
        .add('loadBalancer', 'lb', {}, { name: 'Load balancer' })
        .add(
          'service',
          'api',
          {
            ...api,
            queueCapacity: 200,
            concurrency: 'async',
            maxInFlight: 512,
            deadlinePropagation: true,
          },
          { name: 'API' },
        )
        .add('database', 'db', db, { name: 'Database' })
        .connect('client', 'lb')
        .connect('lb', 'api')
        .connect('api', 'db', { timeoutMs: 900 }),
    ),
  };
}

function writeWave(): ChallengeDefinition {
  const r = rules([...CORE, 'messageQueue'], { drain: true });
  return {
    slug: 'write-wave',
    title: 'Write Wave',
    difficulty: 4,
    sortOrder: 5,
    descriptionMd: [
      'A bulk import starts at 20 s: traffic climbs from **1,000 to 8,000 requests per',
      'second**, and **60% of it is writes**. Writes are slow for the database, and a database',
      'big enough for the peak would sit idle the rest of the time.',
      '',
      'Writes may be stored later, as long as every one of them is in the database by the end',
      'of the run: message queues must be empty, with nothing dead-lettered.',
      '',
      '**Goals:** fewer than 0.5% errors, all queues drained, within budget.',
    ].join('\n'),
    scenario: scenario({
      durationMs: 120_000,
      warmupMs: 10_000,
      traffic: {
        shape: {
          kind: 'spike',
          baseRps: 1000,
          peakRps: 8000,
          startMs: 20_000,
          rampMs: 5000,
          holdMs: 15_000,
        },
        readRatio: 0.4,
        keyspace: { size: 100_000, zipfExponent: 0.99 },
      },
      slos: { maxErrorRate: 0.005 },
      budgetPerHour: 0.92,
    }),
    rules: r,
    starter: design('Write Wave', r, (b) =>
      b
        .add('loadBalancer', 'lb', {}, { name: 'Load balancer' })
        .add('service', 'api', { replicas: 4, workers: 16 }, { name: 'API' })
        .add('database', 'db', { instanceType: 'medium', workers: 100 }, { name: 'Database' })
        .connect('client', 'lb')
        .connect('lb', 'api')
        .connect('api', 'db'),
    ),
    reference: design('Write Wave', r, (b) =>
      b
        .add('loadBalancer', 'lb', {}, { name: 'Load balancer' })
        .add('service', 'api', { replicas: 6, workers: 16, queueCapacity: 500 }, { name: 'API' })
        .add('messageQueue', 'queue', { consumers: 60 }, { name: 'Write queue', y: 340 })
        .add('service', 'writer', { replicas: 2, workers: 16 }, { name: 'Writer', y: 340 })
        .add('database', 'db', { instanceType: 'medium', workers: 100 }, { name: 'Database' })
        .connect('client', 'lb')
        .connect('lb', 'api')
        .connect('api', 'db', { appliesTo: 'read' })
        .connect('api', 'queue', { appliesTo: 'write' })
        .connect('queue', 'writer')
        .connect('writer', 'db'),
    ),
  };
}

export const CHALLENGES: readonly ChallengeDefinition[] = [
  firstContact(),
  flashSale(),
  zoneDown(),
  retryStormSurvivor(),
  writeWave(),
];
