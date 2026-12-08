// The reference benchmark design: client → LB → service (10 replicas,
// 32 workers, async) → cache (100k keys) → DB (medium, 2 read replicas).
import { DesignBuilder, defaultScenario, type Scenario } from '@brownout/shared';
import type { SimInput } from '../src/index';

export function referenceDesign() {
  return new DesignBuilder('Reference benchmark')
    .add('client', 'client')
    .add('loadBalancer', 'lb')
    .add('service', 'api', {
      replicas: 10,
      instanceType: 'medium',
      workers: 32,
      concurrency: 'async',
      maxInFlight: 256,
      queueCapacity: 1000,
    })
    .add('cache', 'cache', { capacityKeys: 100_000, prewarm: true })
    .add('database', 'db', {
      instanceType: 'medium',
      workers: 100,
      queueCapacity: 1000,
      readReplicas: 2,
    })
    .connect('client', 'lb')
    .connect('lb', 'api')
    .connect('api', 'cache')
    .connect('cache', 'db')
    .build();
}

export function referenceInput(
  rps: number,
  durationMs: number,
  warmupMs: number,
  seed = 'bench',
): SimInput {
  const scenario: Scenario = {
    ...defaultScenario(),
    durationMs,
    warmupMs,
    traffic: {
      shape: { kind: 'constant', rps },
      readRatio: 0.9,
      keyspace: { size: 1_000_000, zipfExponent: 0.99 },
    },
  };
  return { design: referenceDesign(), scenario, seed, options: { collectFrames: false } };
}
