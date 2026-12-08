import { DesignBuilder } from '../builder';
import { defaultScenario } from '../defaults';
import type { Design } from '../design';
import type { Scenario } from '../scenario';
import type { Preset } from './types';

function design(withLimiter: boolean): Design {
  const b = new DesignBuilder(withLimiter ? 'Thundering Herd (fixed)' : 'Thundering Herd')
    .add('client', 'client', {}, { name: 'Users' })
    .add('loadBalancer', 'lb', {}, { name: 'Load balancer' })
    .add(
      'service',
      'api',
      {
        replicas: 4,
        workers: 32,
        instanceType: 'medium',
        serviceTime: { kind: 'lognormal', meanMs: 2, p99Ms: 8 },
      },
      { name: 'API' },
    )
    // 13,000 of 100,000 keys at Zipf 1.2 ≈ 95% of reads.
    .add('cache', 'cache', { capacityKeys: 13_000, prewarm: true }, { name: 'Cache' });
  if (withLimiter) {
    b.add('rateLimiter', 'limiter', { ratePerSec: 350, burst: 50 }, { name: 'DB limiter', y: 320 });
  }
  // About 440 reads/s flat out: roughly 20% of the traffic, 3–4× what it normally sees.
  b.add(
    'database',
    'db',
    {
      workers: 8,
      queueCapacity: 1000,
      readTime: { kind: 'lognormal', meanMs: 12, p99Ms: 48 },
      writeTime: { kind: 'lognormal', meanMs: 25, p99Ms: 100 },
      contentionAlpha: 0.5,
    },
    { name: 'Database' },
  )
    .connect('client', 'lb')
    .connect('lb', 'api')
    .connect('api', 'cache');
  if (withLimiter) b.connect('cache', 'limiter', { timeoutMs: 1000 }).connect('limiter', 'db');
  else b.connect('cache', 'db', { timeoutMs: 1000 });
  return b.build();
}

function scenario(): Scenario {
  return {
    ...defaultScenario(),
    durationMs: 60_000,
    warmupMs: 5000,
    traffic: {
      shape: { kind: 'constant', rps: 2000 },
      readRatio: 0.99,
      keyspace: { size: 100_000, zipfExponent: 1.2 },
    },
    faults: [
      { atMs: 20_000, durationMs: 2000, fault: { kind: 'crash', nodeId: 'cache', replica: 0 } },
    ],
  };
}

export function thunderingHerd(): Preset {
  return {
    id: 'thundering-herd',
    title: 'Thundering Herd',
    summary: 'A two-second cache restart sends the whole read load to a small database.',
    seed: 'herd',
    design: design(false),
    scenario: scenario(),
    explanation: {
      watch:
        'The cache answers about 95% of reads, so the database only sees a trickle and is ' +
        'sized for it. At 20 s the cache crashes for 2 s and comes back empty. Every read ' +
        'is now a miss: database arrivals jump more than tenfold, its queue fills, and calls ' +
        'time out before they are answered, so the cache cannot refill from them either. ' +
        'Errors last far longer than the 2 s outage, and recovery follows the hit-ratio ' +
        'curve as the cache slowly warms back up.',
      fix:
        'A rate limiter in front of the database caps it at what it can actually serve. ' +
        'The excess is refused instantly instead of queueing until it times out, so the ' +
        'database keeps answering quickly, every answer refills the cache, and the hit ' +
        'ratio recovers in a fraction of the time. Adding database capacity also works.',
    },
    fixed: { design: design(true), scenario: scenario() },
  };
}
