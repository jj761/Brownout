import { DesignBuilder } from '../builder';
import { defaultScenario } from '../defaults';
import type { Design } from '../design';
import type { Scenario } from '../scenario';
import type { Preset } from './types';

const API = {
  replicas: 4,
  workers: 32,
  instanceType: 'medium',
  queueCapacity: 200,
  serviceTime: { kind: 'lognormal', meanMs: 2, p99Ms: 8 },
} as const;
/** About 1,500 writes/s: 16 workers × ~10 ms, with mild contention. */
const DB = {
  workers: 16,
  queueCapacity: 200,
  writeTime: { kind: 'lognormal', meanMs: 10, p99Ms: 40 },
  contentionAlpha: 0.1,
} as const;

function sync(): Design {
  return new DesignBuilder('Queue to the Rescue')
    .add('client', 'client', {}, { name: 'Users' })
    .add('loadBalancer', 'lb', {}, { name: 'Load balancer' })
    .add('service', 'api', API, { name: 'API' })
    .add('database', 'db', DB, { name: 'Database' })
    .connect('client', 'lb')
    .connect('lb', 'api')
    .connect('api', 'db')
    .build();
}

function queued(): Design {
  return new DesignBuilder('Queue to the Rescue (fixed)')
    .add('client', 'client', {}, { name: 'Users' })
    .add('loadBalancer', 'lb', {}, { name: 'Load balancer' })
    .add('service', 'api', API, { name: 'API' })
    .add('messageQueue', 'queue', { consumers: 20, maxBacklog: 100_000 }, { name: 'Write queue' })
    .add(
      'service',
      'worker',
      {
        replicas: 1,
        workers: 32,
        instanceType: 'medium',
        serviceTime: { kind: 'lognormal', meanMs: 2, p99Ms: 8 },
      },
      { name: 'Writer' },
    )
    .add('database', 'db', DB, { name: 'Database' })
    .connect('client', 'lb')
    .connect('lb', 'api')
    .connect('api', 'queue')
    .connect('queue', 'worker')
    .connect('worker', 'db')
    .build();
}

function scenario(): Scenario {
  return {
    ...defaultScenario(),
    durationMs: 120_000,
    warmupMs: 5000,
    traffic: {
      ...defaultScenario().traffic,
      shape: {
        kind: 'spike',
        baseRps: 500,
        peakRps: 5000,
        startMs: 20_000,
        rampMs: 500,
        holdMs: 10_000,
      },
      readRatio: 0,
    },
  };
}

export function queueRescue(): Preset {
  return {
    id: 'queue-rescue',
    title: 'Queue to the Rescue',
    summary: 'A 10× write spike against a database that sustains 1,500 writes/s.',
    seed: 'queue',
    design: sync(),
    scenario: scenario(),
    explanation: {
      watch:
        'Writes jump from 500 to 5,000 rps for 10 s. The API writes to the database ' +
        'synchronously, and the database can sustain about 1,500 writes/s. Its queue fills ' +
        'within a second and most writes during the spike are rejected: well over a third ' +
        'of users get errors even though the average load over the minute is modest.',
      fix:
        'The API puts each write on a durable queue and answers at once. A fixed pool of ' +
        'consumers drains the queue into the database at a rate it can sustain. Users see ' +
        'fast successes throughout; the spike shows up as a backlog that rises, then drains, ' +
        'and an oldest-message age that peaks and returns to zero. The trade is latency of ' +
        'the write itself, not availability.',
    },
    fixed: { design: queued(), scenario: scenario() },
  };
}
