// Observability: traces, the event log, replica states and SLO evaluation.
import { describe, expect, it } from 'vitest';
import { DesignBuilder, type ScheduledFault, type TraceHop } from '@brownout/shared';
import { createSimulation, runToCompletion, type SimInput } from '../src/index';
import { TRACE_CAP } from '../src/metrics/observe';
import { evaluateSlos } from '../src/metrics/slo';
import { scenario } from './helpers';

/** client → svc: 5 ms each way, 10 ms deterministic service, 200 ms timeout. */
function chain(rps: number, faults: ScheduledFault[] = [], traceEvery = 1): SimInput {
  return {
    seed: 'obs',
    design: new DesignBuilder('obs')
      .add('client', 'client')
      .add('service', 'svc', {
        workers: 64,
        instanceType: 'medium',
        serviceTime: { kind: 'deterministic', valueMs: 10 },
      })
      .connect('client', 'svc', { latencyMs: 5, timeoutMs: 200 })
      .build(),
    scenario: scenario({
      durationMs: 2000,
      warmupMs: 0,
      traffic: { shape: { kind: 'constant', rps } },
      faults,
    }),
    options: { traceEvery },
  };
}

function byRoot(hops: TraceHop[]): Map<number, TraceHop[]> {
  const m = new Map<number, TraceHop[]>();
  for (const h of hops) {
    const list = m.get(h.rootId) ?? [];
    list.push(h);
    m.set(h.rootId, list);
  }
  return m;
}

describe('traces', () => {
  it('a sampled root has a request hop and a response hop with edge timing', () => {
    const sim = createSimulation(chain(100, [], 4));
    sim.advanceTo(1500);
    const roots = byRoot(sim.drainTraces());
    expect(roots.size).toBeGreaterThan(30); // ~150 roots, every 4th sampled
    for (const [rootId, hops] of roots) {
      if (hops[0]!.sendT > 1400) continue; // may still be in flight at 1.5 s
      expect(rootId % 4).toBe(0);
      expect(hops.length).toBe(2);
      const [req, res] = hops as [TraceHop, TraceHop];
      expect([req.dir, req.edgeIndex, req.status]).toEqual([0, 0, 'OK']);
      expect(req.arriveT - req.sendT).toBeCloseTo(5, 9);
      expect([res.dir, res.status]).toEqual([1, 'OK']);
      expect(res.sendT - req.arriveT).toBeCloseTo(10, 9); // service time
      expect(res.arriveT - res.sendT).toBeCloseTo(5, 9);
    }
  });

  it('a request sent into a partition is drawn as a timeout at sendT + timeout', () => {
    const sim = createSimulation(
      chain(100, [{ atMs: 1000, fault: { kind: 'partition', edgeId: 'client-svc' } }]),
    );
    sim.advanceTo(2000);
    const hops = sim.drainTraces();
    const cut = hops.filter((h) => h.sendT >= 1000);
    expect(cut.length).toBeGreaterThan(50);
    for (const h of cut) {
      expect([h.dir, h.status]).toEqual([0, 'TIMEOUT']);
      expect(h.arriveT - h.sendT).toBeCloseTo(200, 9);
    }
    // Responses already on the wire when the partition starts are dropped: no hop.
    expect(hops.some((h) => h.dir === 1 && h.arriveT > 1000 + 5)).toBe(false);
  });

  it('drains empty the buffers; past TRACE_CAP hops are counted, not kept', () => {
    // 100,000 rps × 2 s × 2 hops = ~400,000 hops if never drained.
    const sim = createSimulation(chain(100_000));
    sim.advanceTo(2000);
    expect(sim.drainTraces().length).toBe(TRACE_CAP);
    expect(sim.stats().tracesDropped).toBeGreaterThan(250_000);
    expect(sim.drainTraces()).toEqual([]);
    // Draining every 100 ms keeps everything.
    const live = createSimulation(chain(100_000));
    let kept = 0;
    for (let t = 100; t <= 2000; t += 100) {
      live.advanceTo(t);
      kept += live.drainTraces().length;
    }
    expect(live.stats().tracesDropped).toBe(0);
    expect(kept).toBeGreaterThan(390_000);
  });
});

describe('event log', () => {
  it('records fault start and end with node, time and level; drain empties it', () => {
    const sim = createSimulation(
      chain(100, [
        { atMs: 500, durationMs: 300, fault: { kind: 'crash', nodeId: 'svc', replica: 0 } },
      ]),
    );
    sim.advanceTo(2000);
    const log = sim.drainLog();
    const codes = log.map((e) => [e.code, e.t, e.nodeId]);
    expect(codes).toEqual([
      ['FAULT_START', 500, 'svc'],
      ['FAULT_END', 800, 'svc'],
    ]);
    expect(log[0]!.message.length).toBeGreaterThan(0);
    for (let i = 1; i < log.length; i++) expect(log[i]!.t).toBeGreaterThanOrEqual(log[i - 1]!.t);
    expect(sim.drainLog()).toEqual([]);
    expect(sim.stats().logsDropped).toBe(0);
  });
});

describe('replica states', () => {
  function scaled(): SimInput {
    return {
      seed: 'states',
      design: new DesignBuilder('states')
        .add('client', 'client')
        .add('service', 'svc', {
          replicas: 4,
          workers: 100,
          instanceType: 'large',
          serviceTime: { kind: 'deterministic', valueMs: 1000 },
          autoscaling: {
            enabled: true,
            min: 1,
            max: 6,
            targetUtilization: 0.5,
            evaluationIntervalMs: 10_000,
            provisioningDelayMs: 20_000,
            cooldownMs: 30_000,
          },
        })
        .connect('client', 'svc', { timeoutMs: 5000 })
        .build(),
      scenario: scenario({
        durationMs: 70_000,
        warmupMs: 0,
        traffic: {
          shape: {
            kind: 'steps',
            steps: [
              { atMs: 0, rps: 20 },
              { atMs: 15_000, rps: 300 },
            ],
          },
        },
        faults: [
          { atMs: 5000, durationMs: 3000, fault: { kind: 'hang', nodeId: 'svc', replica: 0 } },
          {
            atMs: 5000,
            durationMs: 3000,
            fault: { kind: 'slow', nodeId: 'svc', replica: 1, multiplier: 2 },
          },
        ],
      }),
    };
  }

  it('reports up / hung / slow / draining / provisioning per replica', () => {
    const sim = createSimulation(scaled());
    const svc = () => sim.replicaStates().nodes.find((n) => n.id === 'svc')!.replicas;

    sim.advanceTo(6000);
    const early = svc();
    expect(early.map((r) => r.state)).toEqual(['up', 'up', 'up', 'up']);
    expect(early.map((r) => r.hung)).toEqual([true, false, false, false]);
    expect(early.map((r) => r.slow)).toEqual([false, true, false, false]);
    expect(early[2]!.busy).toBeGreaterThan(0); // ~20 rps × 1 s spread over the replicas

    // 10 s: u ≈ 0.05 of 4 replicas → desired 1. The highest-index replicas drain; they
    // keep serving their in-flight calls (up to 1 s), then disappear from the snapshot.
    sim.advanceTo(10_000);
    expect(svc().map((r) => r.state)).toEqual(['up', 'draining', 'draining', 'draining']);
    sim.advanceTo(12_000);
    expect(svc().length).toBe(1);

    // 15 s: 300 rps saturates the last replica (u ≈ 1). The cooldown from the 10 s scale-down
    // blocks the 20 s and 30 s evaluations; at 40 s desired = ceil(1 · 1 / 0.5) = 2.
    sim.advanceTo(40_000);
    expect(svc().map((r) => r.state)).toEqual(['up', 'provisioning']);
    sim.advanceTo(65_000); // ready 20 s later
    expect(svc().map((r) => r.state)).toEqual(['up', 'up']);
  });
});

describe('SLOs and budget', () => {
  const base = () => chain(500, [], 0);

  it('passing objectives', () => {
    const input = base();
    // successRatio = ok / sent: the ~10 roots still in flight at the end of this short run
    // count against it (unlike errorRate), so a hang near the end cannot hide.
    input.scenario.slos = { p50Ms: 25, p99Ms: 25, maxErrorRate: 0.001, minSuccessRatio: 0.98 };
    input.scenario.budgetPerHour = 10;
    const s = runToCompletion(input);
    expect(s.slo!.pass).toBe(true);
    expect(s.slo!.results.map((r) => r.name)).toEqual([
      'p50Ms',
      'p99Ms',
      'maxErrorRate',
      'minSuccessRatio',
      'budgetPerHour',
    ]);
    expect(s.slo!.results[0]!.actual).toBeCloseTo(20, 6); // 5 + 10 + 5 ms
  });

  it('a missed latency objective and an exceeded budget fail', () => {
    const input = base();
    input.scenario.slos = { p99Ms: 19 };
    input.scenario.budgetPerHour = 0.001;
    const s = runToCompletion(input);
    expect(s.slo!.pass).toBe(false);
    expect(s.slo!.results.map((r) => [r.name, r.pass])).toEqual([
      ['p99Ms', false],
      ['budgetPerHour', false],
    ]);
  });

  it('no objectives → no SLO block; missing data fails', () => {
    expect(runToCompletion(base()).slo).toBeUndefined();
    const input = base();
    input.scenario.slos = { p99Ms: 100 };
    const s = runToCompletion(input);
    const empty = { ...s, latency: { ...s.latency, p99: null } };
    expect(evaluateSlos(input.scenario, empty)!.pass).toBe(false);
  });
});
