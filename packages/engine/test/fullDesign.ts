// A design that uses every component type, with retries, fan-out and faults.
import { DesignBuilder } from '@brownout/shared';
import type { SimInput } from '../src/index';
import { scenario } from './helpers';

export function fullDesignInput(seed = 'full', options: SimInput['options'] = {}): SimInput {
  const design = new DesignBuilder('Everything')
    .add('client', 'client')
    .add('rateLimiter', 'rl', { ratePerSec: 900, burst: 200 })
    .add('loadBalancer', 'lb', {
      strategy: 'p2c',
      healthCheck: { intervalMs: 500, unhealthyThreshold: 2, healthyThreshold: 2 },
    })
    .add('service', 'api', {
      replicas: 3,
      workers: 16,
      concurrency: 'async',
      maxInFlight: 64,
      queueCapacity: 50,
      serviceTime: { kind: 'lognormal', meanMs: 2, p99Ms: 10 },
      deadlinePropagation: true,
    })
    .add('cache', 'cache', { capacityKeys: 2000, prewarm: true })
    .add('database', 'db', {
      readReplicas: 1,
      readsFromPrimary: false,
      failover: { enabled: true, delayMs: 1500 },
      workers: 20,
    })
    .add('circuitBreaker', 'cb', { minimumCalls: 10, windowMs: 2000, openMs: 1000 })
    .add('service', 'payments', {
      replicas: 2,
      workers: 8,
      serviceTime: { kind: 'exponential', meanMs: 3 },
    })
    .add('messageQueue', 'mq', { consumers: 4, maxDeliveries: 2, redeliveryDelayMs: 200 })
    .add('service', 'worker', {
      replicas: 1,
      workers: 4,
      callMode: 'parallel',
      serviceTime: { kind: 'exponential', meanMs: 2 },
    })
    .connect('client', 'rl', {
      timeoutMs: 800,
      retry: { maxAttempts: 2, backoff: 'exponential', baseMs: 20, jitter: 'full' },
    })
    .connect('rl', 'lb')
    .connect('lb', 'api', { timeoutMs: 600 })
    .connect('api', 'cache', { appliesTo: 'read', timeoutMs: 300 })
    .connect('cache', 'db', { timeoutMs: 250 })
    .connect('api', 'cb', {
      appliesTo: 'write',
      timeoutMs: 300,
      retry: { maxAttempts: 3, backoff: 'fixed', baseMs: 10, jitter: 'equal' },
    })
    .connect('cb', 'payments', { timeoutMs: 200 })
    .connect('api', 'mq', { appliesTo: 'write', callProbability: 0.5 })
    .connect('mq', 'worker', { timeoutMs: 500 })
    .connect('worker', 'db', { timeoutMs: 400, callProbability: 0.7 })
    .build();

  return {
    design,
    seed,
    options,
    scenario: scenario({
      durationMs: 12_000,
      warmupMs: 1000,
      traffic: {
        shape: { kind: 'ramp', fromRps: 300, toRps: 1100, startMs: 0, endMs: 10_000 },
        readRatio: 0.7,
        keyspace: { size: 20_000, zipfExponent: 0.9 },
      },
      faults: [
        { atMs: 2000, durationMs: 2000, fault: { kind: 'crash', nodeId: 'api', replica: 1 } },
        { atMs: 3000, durationMs: 1500, fault: { kind: 'hang', nodeId: 'worker', replica: 0 } },
        { atMs: 4000, durationMs: 3000, fault: { kind: 'crash', nodeId: 'db', replica: 0 } },
        {
          atMs: 5000,
          durationMs: 2000,
          fault: { kind: 'slow', nodeId: 'db', replica: 'all', multiplier: 4 },
        },
        { atMs: 6000, durationMs: 1000, fault: { kind: 'partition', edgeId: 'cb-payments' } },
        {
          atMs: 7500,
          durationMs: 2000,
          fault: { kind: 'errorRate', nodeId: 'payments', fraction: 0.3 },
        },
        { atMs: 8000, durationMs: 500, fault: { kind: 'crash', nodeId: 'cache', replica: 0 } },
        { atMs: 9000, durationMs: 1000, fault: { kind: 'zoneOutage', zone: 0 } },
      ],
    }),
  };
}
