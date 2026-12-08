import { DesignBuilder } from '../builder';
import { defaultScenario } from '../defaults';
import type { Design } from '../design';
import type { Scenario } from '../scenario';
import type { Preset } from './types';

function design(strategy: 'round_robin' | 'least_outstanding'): Design {
  return new DesignBuilder(strategy === 'round_robin' ? 'Gray Failure' : 'Gray Failure (fixed)')
    .add('client', 'client', {}, { name: 'Users' })
    .add(
      'loadBalancer',
      'lb',
      { strategy, healthCheck: { intervalMs: 2000, unhealthyThreshold: 2, healthyThreshold: 2 } },
      { name: 'Load balancer' },
    )
    .add(
      'service',
      'api',
      {
        replicas: 4,
        workers: 4,
        queueCapacity: 40,
        serviceTime: { kind: 'lognormal', meanMs: 10, p99Ms: 40 },
      },
      { name: 'API' },
    )
    .connect('client', 'lb')
    .connect('lb', 'api')
    .build();
}

function scenario(): Scenario {
  return {
    ...defaultScenario(),
    durationMs: 60_000,
    warmupMs: 5000,
    // Each replica serves 4 workers / 10 ms = 400 rps: 160 rps is a tenth of the capacity.
    // Slowed 10×, replica 2 serves 40 rps, exactly the quarter round robin keeps sending it.
    traffic: { ...defaultScenario().traffic, shape: { kind: 'constant', rps: 160 } },
    faults: [{ atMs: 10_000, fault: { kind: 'slow', nodeId: 'api', replica: 2, multiplier: 10 } }],
  };
}

export function grayFailure(): Preset {
  return {
    id: 'gray-failure',
    title: 'Gray Failure',
    summary: 'One replica turns 10× slower but still passes every health check.',
    seed: 'gray',
    design: design('round_robin'),
    scenario: scenario(),
    explanation: {
      watch:
        'At 10 s replica 2 of the API becomes 10× slower. It still answers health checks, ' +
        'so the load balancer keeps it in rotation, and round robin keeps sending it a ' +
        'quarter of all requests: exactly as many as it can now serve. Its queue stays ' +
        'nearly full, a quarter of all requests are slow, and p99 jumps from about 45 ms ' +
        'to about a second. The service is only at a tenth of its capacity overall, nothing ' +
        'is marked unhealthy, and no health-check alarm would fire.',
      fix:
        'Least-outstanding routing sends each request to the replica with the fewest ' +
        'requests in progress. A slow replica holds on to its requests longer, so it is ' +
        'almost never the least busy and receives a tiny share of traffic, without anyone ' +
        'having to detect the failure. p99 returns close to normal. Power-of-two-choices ' +
        'works the same way with less coordination, but at light load its random pairs ' +
        'often tie, so it still sends the slow replica a few percent of requests.',
    },
    fixed: { design: design('least_outstanding'), scenario: scenario() },
  };
}
