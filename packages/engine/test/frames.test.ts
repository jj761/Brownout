import { frameLayout, readGlobal, readNode, readEdge } from '@brownout/shared';
import { describe, expect, it } from 'vitest';
import { createSimulation } from '../src/index';
import { stationInput } from './helpers';

describe('frames and timeline', () => {
  it('produces one frame per interval with consistent totals', () => {
    const input = stationInput({
      rps: 1000,
      workers: 2,
      serviceTime: { kind: 'exponential', meanMs: 1 },
      durationMs: 10_050,
      warmupMs: 1000,
    });
    const sim = createSimulation(input);
    sim.advanceTo(10_050);
    const { buffer, count, frameSize } = sim.drainFrames();
    const layout = frameLayout(2, 1);
    expect(frameSize).toBe(layout.frameSize);
    expect(count).toBe(101); // 100 full frames + the final 50 ms partial frame
    expect(readGlobal(buffer, layout, 0, 'tEnd')).toBe(100);
    expect(readGlobal(buffer, layout, count - 1, 'tEnd')).toBe(10_050);

    let sent = 0;
    let arrivals = 0;
    let calls = 0;
    for (let f = 0; f < count; f++) {
      sent += readGlobal(buffer, layout, f, 'rootsSent');
      arrivals += readNode(buffer, layout, f, 1, 'arrivals');
      calls += readEdge(buffer, layout, f, 0, 'calls');
      const util = readNode(buffer, layout, f, 1, 'utilization');
      expect(util >= 0 && util <= 1).toBe(true);
      expect(readNode(buffer, layout, f, 1, 'replicasUp')).toBe(1);
    }
    const s = sim.summary();
    expect(sent).toBe(s.roots.sent);
    expect(calls).toBe(s.roots.sent);
    expect(arrivals).toBe(s.nodes[1]!.arrivals);

    expect(s.timeline).toHaveLength(11);
    expect(s.timeline[0]!.t).toBe(1000);
    expect(s.timeline[10]!.t).toBe(10_050);
    const okFromTimeline = s.timeline.reduce(
      (a, p, i) => a + (p.successRps * (p.t - (i === 0 ? 0 : s.timeline[i - 1]!.t))) / 1000,
      0,
    );
    expect(okFromTimeline).toBeCloseTo(s.roots.ok, 6);
  });

  it('evaluates SLOs and budget', () => {
    const input = stationInput({
      rps: 500,
      workers: 1,
      serviceTime: { kind: 'exponential', meanMs: 1 },
      durationMs: 20_000,
      warmupMs: 2000,
    });
    input.scenario.slos = { p99Ms: 50, maxErrorRate: 0.01, p50Ms: 0.1 };
    input.scenario.budgetPerHour = 1;
    const sim = createSimulation(input);
    sim.advanceTo(20_000);
    const slo = sim.summary().slo!;
    const byName = Object.fromEntries(slo.results.map((r) => [r.name, r.pass]));
    expect(byName).toEqual({ p50Ms: false, p99Ms: true, maxErrorRate: true, budgetPerHour: true });
    expect(slo.pass).toBe(false);
    expect(sim.summary().costPerHour).toBeCloseTo(0.04, 10); // one small replica
  });
});
