// Gray Failure: a slow replica that passes every health check.
import { STATUSES, getPreset, type PresetVariant } from '@brownout/shared';
import { describe, expect, it } from 'vitest';
import { createSimulation } from '../../src/index';
import type { RootRecord } from '../helpers';
import { SCENARIO_SEEDS, lazy, okQuantile, sentIn } from './metrics';

const preset = getPreset('gray-failure')!;
const SLOW = 2;

/** Runs a variant, measuring each API replica's share of arrivals from 15 s to the end. */
function run(v: PresetVariant, seed: string) {
  const roots: RootRecord[] = [];
  const sim = createSimulation(
    { design: v.design, scenario: v.scenario, seed },
    {
      onRootFinished: (sentAt, t, status) =>
        roots.push({ sentAt, latency: t - sentAt, status: STATUSES[status]! }),
    },
  );
  const arrivals = () =>
    sim
      .replicaStates()
      .nodes.find((n) => n.id === 'api')!
      .replicas.map((r) => r.arrivals);
  sim.advanceTo(15_000);
  const from = arrivals();
  sim.advanceTo(v.scenario.durationMs);
  const delta = arrivals().map((a, i) => a - from[i]!);
  return {
    slowShare: delta[SLOW]! / delta.reduce((a, b) => a + b, 0),
    p99Before: okQuantile(sentIn(roots, 0, 10_000), 0.99),
    p99After: okQuantile(sentIn(roots, 15_000, 59_000), 0.99),
    unhealthyMarks: sim.drainLog().filter((e) => e.code === 'LB_MARK_UNHEALTHY').length,
    failed: sim.summary().roots.failed,
    sent: sim.summary().roots.sent,
  };
}

describe.each(SCENARIO_SEEDS)('Gray Failure, seed %s', (seed) => {
  const broken = lazy(() => run(preset, seed));
  const fixed = lazy(() => run(preset.fixed, seed));

  it('round robin keeps sending the slow replica ~25% of requests; p99 suffers', () => {
    const r = broken();
    expect(Math.abs(r.slowShare - 0.25)).toBeLessThan(0.005);
    expect(r.p99After).toBeGreaterThan(10 * r.p99Before);
    expect(r.failed / r.sent).toBeLessThan(0.01); // slow; a few rejected from its full queue
  });

  it('the load balancer never marks the slow replica unhealthy', () => {
    expect(broken().unhealthyMarks).toBe(0);
    expect(fixed().unhealthyMarks).toBe(0);
  });

  it('fixed: least-outstanding routes around it and p99 is over 3× better', () => {
    const r = fixed();
    expect(r.slowShare).toBeLessThan(0.08);
    expect(broken().p99After / r.p99After).toBeGreaterThan(3);
    expect(r.failed).toBe(0);
  });
});
