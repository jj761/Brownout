// Load balancer: strategies and health checks.
import { describe, expect, it } from 'vitest';
import { DesignBuilder, type ScheduledFault } from '@brownout/shared';
import type { SimInput } from '../../src/index';
import { fullRun, scenario } from '../helpers';

type Strategy = 'round_robin' | 'random' | 'least_outstanding' | 'p2c';

function lbInput(strategy: Strategy, faults: ScheduledFault[] = [], rps = 1000): SimInput {
  return {
    seed: `lb-${strategy}`,
    design: new DesignBuilder('lb')
      .add('client', 'client')
      .add('loadBalancer', 'lb', {
        strategy,
        healthCheck: { intervalMs: 1000, unhealthyThreshold: 3, healthyThreshold: 2 },
      })
      .add('service', 'a', {
        replicas: 2,
        workers: 16,
        serviceTime: { kind: 'exponential', meanMs: 4 },
      })
      .add('service', 'b', {
        replicas: 2,
        workers: 16,
        serviceTime: { kind: 'exponential', meanMs: 4 },
      })
      .connect('client', 'lb')
      .connect('lb', 'a')
      .connect('lb', 'b')
      .build(),
    scenario: scenario({
      durationMs: 30_000,
      warmupMs: 0,
      traffic: { shape: { kind: 'constant', rps } },
      faults,
    }),
  };
}

/** Calls per replica: [a0, a1, b0, b1], from the replica-level routing of each node. */
function perNode(input: SimInput) {
  const run = fullRun(input);
  const a = run.summary.nodes[2]!.arrivals;
  const b = run.summary.nodes[3]!.arrivals;
  return { run, a, b, total: a + b };
}

describe('load balancer strategies', () => {
  it('round_robin cycles through the flattened targets of every edge', () => {
    // Order a0, a1, b0, b1: node totals are never more than 2 apart.
    const { a, b } = perNode(lbInput('round_robin'));
    expect(Math.abs(a - b)).toBeLessThanOrEqual(2);
  });

  it('random spreads evenly (±3%)', () => {
    const { a, total } = perNode(lbInput('random'));
    expect(Math.abs(a / total - 0.5)).toBeLessThan(0.015);
  });

  const slowA0: ScheduledFault[] = [
    { atMs: 0, fault: { kind: 'slow', nodeId: 'a', replica: 0, multiplier: 10 } },
  ];

  it('outstanding-aware strategies route around a slow replica; round_robin does not', () => {
    // a0 is 10× slower. a = a0 + a1 and b = b0 + b1 ≈ 2·a1, so a0 ≈ a − b/2.
    const share = (strategy: Strategy) => {
      const { run, a, b, total } = perNode(lbInput(strategy, slowA0, 1500));
      return { slowShare: (a - b / 2) / total, p99: run.summary.latency.p99! };
    };
    const rr = share('round_robin');
    expect(Math.abs(rr.slowShare - 0.25)).toBeLessThan(0.01);
    for (const s of ['least_outstanding', 'p2c'] as const) {
      const smart = share(s);
      expect(smart.slowShare, s).toBeLessThan(0.12);
      expect(smart.p99, s).toBeLessThan(rr.p99 / 1.5);
    }
  });

  it('least_outstanding breaks ties by lowest index', () => {
    // Very light load: nothing is ever outstanding, so every call goes to target 0 (a0).
    const { a, b } = perNode(lbInput('least_outstanding', [], 5));
    expect(b).toBe(0);
    expect(a).toBeGreaterThan(100);
  });
});

describe('load balancer health checks', () => {
  it('marks a crashed replica unhealthy after threshold × interval, healthy after recovery', () => {
    const run = fullRun(
      lbInput('round_robin', [
        { atMs: 5500, durationMs: 10_000, fault: { kind: 'crash', nodeId: 'b', replica: 1 } },
      ]),
    );
    const unhealthy = run.log.filter((e) => e.code === 'LB_MARK_UNHEALTHY');
    const healthy = run.log.filter((e) => e.code === 'LB_MARK_HEALTHY');
    expect(unhealthy.map((e) => e.t)).toEqual([8000]); // fails at 6000, 7000, 8000
    expect(healthy.map((e) => e.t)).toEqual([17_000]); // recovered 15500; passes 16000, 17000
    // While unhealthy, the LB sends it nothing: b's other replica takes half of b's share.
    const unavailable = run.summary.failuresByStatus.UNAVAILABLE;
    expect(unavailable).toBeGreaterThan(0.25 * 1000 * 2.5 * 0.9); // 5.5 s → 8 s at 1/4
    expect(unavailable).toBeLessThan(0.25 * 1000 * 2.5 * 1.1);
    const healthyCount = run.node('lb', 'extraA');
    expect(healthyCount[50]).toBe(4); // t = 5 s
    expect(healthyCount[100]).toBe(3); // t = 10 s
    expect(healthyCount[200]).toBe(4); // t = 20 s
  });

  it('with no healthy target, calls fail UNAVAILABLE at the LB', () => {
    const run = fullRun(
      lbInput('p2c', [
        { atMs: 2000, fault: { kind: 'crash', nodeId: 'a', replica: 'all' } },
        { atMs: 2000, fault: { kind: 'crash', nodeId: 'b', replica: 'all' } },
      ]),
    );
    expect(run.node('lb', 'extraA').at(-1)).toBe(0);
    const lbFailed = run.node('lb', 'failed');
    expect(lbFailed.at(-1)).toBeGreaterThan(90); // ~100 calls per 100 ms frame
    expect(run.node('a', 'arrivals').at(-1)).toBe(0);
  });
});
