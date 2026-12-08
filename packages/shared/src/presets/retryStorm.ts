import { DesignBuilder } from '../builder';
import { defaultScenario } from '../defaults';
import type { Design } from '../design';
import type { Scenario } from '../scenario';
import type { Preset } from './types';

const API = {
  replicas: 2,
  workers: 16,
  concurrency: 'blocking',
  queueCapacity: 2500,
  serviceTime: { kind: 'lognormal', meanMs: 2, p99Ms: 8 },
} as const;
const DB = {
  instanceType: 'medium',
  workers: 100,
  queueCapacity: 1000,
  contentionAlpha: 0.5,
} as const;

function broken(): Design {
  return new DesignBuilder('Retry Storm')
    .add('client', 'client', {}, { name: 'Users' })
    .add('loadBalancer', 'lb', {}, { name: 'Load balancer' })
    .add('service', 'api', API, { name: 'API' })
    .add('database', 'db', DB, { name: 'Database' })
    .connect('client', 'lb', {
      timeoutMs: 1000,
      retry: { maxAttempts: 3, backoff: 'none', jitter: 'none' },
    })
    .connect('lb', 'api')
    .connect('api', 'db')
    .build();
}

function fixed(): Design {
  return new DesignBuilder('Retry Storm (fixed)')
    .add('client', 'client', {}, { name: 'Users' })
    .add('loadBalancer', 'lb', {}, { name: 'Load balancer' })
    .add('service', 'api', { ...API, deadlinePropagation: true }, { name: 'API' })
    .add(
      'circuitBreaker',
      'breaker',
      {
        failureRateThreshold: 0.5,
        minimumCalls: 20,
        windowMs: 5000,
        openMs: 2000,
        halfOpenCalls: 10,
      },
      { name: 'Breaker', y: 320 },
    )
    .add('database', 'db', DB, { name: 'Database' })
    .connect('client', 'lb', {
      timeoutMs: 1000,
      retry: { maxAttempts: 3, backoff: 'exponential', baseMs: 200, maxMs: 2000, jitter: 'full' },
    })
    .connect('lb', 'api')
    .connect('api', 'breaker')
    .connect('breaker', 'db')
    .build();
}

function scenario(): Scenario {
  return {
    ...defaultScenario(),
    durationMs: 90_000,
    warmupMs: 5000,
    traffic: { ...defaultScenario().traffic, shape: { kind: 'constant', rps: 2350 } },
    faults: [
      {
        atMs: 20_000,
        durationMs: 10_000,
        fault: { kind: 'slow', nodeId: 'db', replica: 'all', multiplier: 4 },
      },
    ],
  };
}

export function retryStorm(): Preset {
  return {
    id: 'retry-storm',
    title: 'Retry Storm',
    summary: 'A 10-second database slowdown that the system never recovers from.',
    seed: 'storm',
    design: broken(),
    scenario: scenario(),
    explanation: {
      watch:
        'The API runs at about 60% utilization until the database slows down 4× at 20 s. ' +
        'Requests start taking longer than the client’s 1 s timeout, and the client retries ' +
        'each one immediately, up to 3 times, so offered load nearly triples. The API keeps ' +
        'working on requests whose callers already gave up, its queue fills with dead work, ' +
        'and every new request waits behind it. When the slowdown ends at 30 s nothing ' +
        'improves: the retries alone keep the system overloaded. This is a metastable failure.',
      fix:
        'Three changes break the loop. Exponential backoff with full jitter spreads retries ' +
        'out instead of tripling load at once. Deadline propagation lets the API drop work ' +
        'whose caller has already timed out. A circuit breaker in front of the database fails ' +
        'fast while it is struggling, freeing API workers. The system degrades during the ' +
        'slowdown and recovers within seconds after it ends.',
    },
    fixed: { design: fixed(), scenario: scenario() },
  };
}
