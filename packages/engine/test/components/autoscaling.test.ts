// Autoscaling and cost (amendment A13).
import { describe, expect, it } from 'vitest';
import { DesignBuilder, PRICES } from '@brownout/shared';
import type { SimInput } from '../../src/index';
import { fullRun, scenario } from '../helpers';

function scaled(shape: SimInput['scenario']['traffic']['shape']): SimInput {
  return {
    seed: 'scale',
    design: new DesignBuilder('scale')
      .add('client', 'client')
      .add('loadBalancer', 'lb')
      .add('service', 'svc', {
        replicas: 2,
        workers: 10,
        queueCapacity: 100_000,
        serviceTime: { kind: 'deterministic', valueMs: 10 },
        autoscaling: {
          enabled: true,
          min: 2,
          max: 10,
          targetUtilization: 0.5,
          evaluationIntervalMs: 10_000,
          provisioningDelayMs: 20_000,
          cooldownMs: 30_000,
        },
      })
      .connect('client', 'lb')
      .connect('lb', 'svc')
      .build(),
    scenario: scenario({ durationMs: 120_000, warmupMs: 0, traffic: { shape } }),
  };
}

describe('autoscaling', () => {
  it('sustained high utilization adds replicas after the provisioning delay; cost rises', () => {
    // 2 replicas × 10 workers × 10 ms = 2,000 rps capacity; 1,600 rps → u = 0.8.
    // desired = ceil(2 · 0.8 / 0.5) = 4 → +2 at the first evaluation (10 s), ready at 30 s.
    const run = fullRun(scaled({ kind: 'constant', rps: 1600 }));
    const up = run.node('svc', 'replicasUp');
    const total = run.node('svc', 'replicasTotal');
    expect(up[50]).toBe(2);
    expect(total[105]).toBe(4); // provisioning replicas are billed (A13)
    expect(up[295]).toBe(2);
    expect(up[305]).toBe(4);
    const scaleUp = run.log.find((e) => e.code === 'SCALE_UP')!;
    expect(scaleUp.t).toBe(10_000);
    expect(run.log.filter((e) => e.code === 'REPLICA_READY').map((e) => e.t)).toEqual([
      30_000, 30_000,
    ]);
    const cost = run.global('costPerHour');
    const lb = PRICES.loadBalancer;
    expect(cost[50]).toBeCloseTo(lb + 2 * PRICES.service.small, 9);
    expect(cost[105]).toBeCloseTo(lb + 4 * PRICES.service.small, 9);
    // u = 0.4 at 4 replicas: desired = ceil(4 · 0.4 / 0.5) = 4, so it stays there.
    expect(up.at(-1)).toBe(4);
  });

  it('scales down by draining the highest-index replicas when load drops', () => {
    const run = fullRun(
      scaled({
        kind: 'steps',
        steps: [
          { atMs: 0, rps: 1600 },
          { atMs: 50_000, rps: 200 },
        ],
      }),
    );
    const scaleDown = run.log.find((e) => e.code === 'SCALE_DOWN')!;
    // Load drops at 50 s; the 60 s evaluation sees u ≈ 0.1 of 4 → desired = 2 (min).
    expect(scaleDown.t).toBe(60_000);
    expect(run.node('svc', 'replicasTotal').at(-1)).toBe(2);
    expect(run.summary.roots.failed).toBe(0); // draining loses no calls
  });
});
