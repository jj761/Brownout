import { DesignBuilder } from '../builder';
import { defaultScenario } from '../defaults';
import type { Scenario } from '../scenario';
import type { Preset } from './types';

const service = (replicas: number) =>
  new DesignBuilder('The Hockey Stick')
    .add('client', 'client', {}, { name: 'Users' })
    .add('loadBalancer', 'lb', {}, { name: 'Load balancer' })
    .add(
      'service',
      'api',
      {
        replicas,
        workers: 8,
        concurrency: 'blocking',
        queueCapacity: 1000,
        serviceTime: { kind: 'lognormal', meanMs: 10, p99Ms: 40 },
      },
      { name: 'API' },
    )
    .connect('client', 'lb')
    .connect('lb', 'api')
    .build();

function scenario(): Scenario {
  return {
    ...defaultScenario(),
    durationMs: 60_000,
    warmupMs: 0,
    traffic: {
      ...defaultScenario().traffic,
      shape: { kind: 'ramp', fromRps: 100, toRps: 1800, startMs: 0, endMs: 60_000 },
    },
  };
}

export function hockeyStick(): Preset {
  return {
    id: 'hockey-stick',
    title: 'The Hockey Stick',
    summary: 'Latency stays flat, then explodes as utilization nears 100%.',
    seed: 'hockey',
    design: service(2),
    scenario: scenario(),
    explanation: {
      watch:
        'Traffic ramps linearly from 100 to 1,800 rps against two replicas that can serve ' +
        'about 1,600 rps. Watch the p99 chart: it barely moves for most of the run, then ' +
        'bends sharply upward once API utilization passes roughly 85%. Queueing delay grows ' +
        'like 1/(1−ρ), so the last few percent of utilization cost far more latency than the first 80.',
      fix:
        'A third replica keeps peak utilization near 75%, below the knee. Capacity planning ' +
        '(or autoscaling well ahead of the ramp) means sizing for the peak with headroom, not ' +
        'for the average.',
    },
    fixed: { design: service(3), scenario: scenario() },
  };
}
