// Faults (amendments A3, A4, A6, A9).
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { DesignBuilder, type Fault, type ScheduledFault } from '@brownout/shared';
import { createSimulation, runToCompletion, type SimInput } from '../../src/index';
import { fullDesignInput } from '../fullDesign';
import { bytesEqual, collectRoots, concatFrames, scenario } from '../helpers';

function runAll(input: SimInput) {
  const sim = createSimulation(input);
  sim.advanceTo(input.scenario.durationMs);
  return { frames: sim.drainFrames().buffer, summary: sim.summary() };
}

/** The scenario's fault actions in timeline order: (t, start|end, fault index). */
function actions(faults: ScheduledFault[]) {
  const list: { t: number; seq: number; start: boolean; i: number }[] = [];
  faults.forEach((f, i) => {
    list.push({ t: f.atMs, seq: 2 * i, start: true, i });
    if (f.durationMs !== undefined) {
      list.push({ t: f.atMs + f.durationMs, seq: 2 * i + 1, start: false, i });
    }
  });
  return list.sort((a, b) => a.t - b.t || a.seq - b.seq);
}

describe('live injection replays identically as scheduled faults (amendment A3)', () => {
  const scheduled = fullDesignInput();
  const reference = runAll(scheduled);

  it('every fault kind, injected live at its scheduled time, with random chunking', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 1500 }), { maxLength: 12 }), (steps) => {
        const live: SimInput = {
          ...scheduled,
          scenario: { ...scheduled.scenario, faults: [] },
        };
        const sim = createSimulation(live);
        const batches = [];
        const ids = new Map<number, number>();
        let t = 0;
        let s = 0;
        for (const a of actions(scheduled.scenario.faults)) {
          // Arbitrary chunks up to the action time, then exactly to it.
          while (s < steps.length && t + steps[s]! < a.t) {
            t += steps[s++]!;
            sim.advanceTo(t);
            batches.push(sim.drainFrames());
          }
          sim.advanceTo(a.t);
          t = a.t;
          if (a.start) {
            const r = sim.inject(scheduled.scenario.faults[a.i]!.fault);
            expect(r.atMs).toBe(a.t);
            ids.set(a.i, r.id);
          } else {
            expect(sim.clearFault(ids.get(a.i)!)).toBe(a.t);
          }
        }
        sim.advanceTo(live.scenario.durationMs);
        batches.push(sim.drainFrames());
        expect(bytesEqual(concatFrames(batches), reference.frames)).toBe(true);
        expect(sim.summary()).toEqual(reference.summary);
      }),
      { numRuns: 8 },
    );
  });

  it('injecting while paused mid-instant (budget) defers to the same point', () => {
    // Zero latency: SERVICE_DONE at t schedules RESPONSE at the same t, so a budget pause
    // often leaves same-time events pending when the fault is injected.
    const base: SimInput = {
      seed: 'mid',
      design: new DesignBuilder('mid')
        .add('client', 'client')
        .add('service', 'svc', {
          replicas: 2,
          workers: 4,
          serviceTime: { kind: 'deterministic', valueMs: 2 },
        })
        .connect('client', 'svc', { latencyMs: 0, timeoutMs: 50 })
        .build(),
      scenario: scenario({
        durationMs: 4000,
        warmupMs: 0,
        traffic: { shape: { kind: 'constant', rps: 2000 } },
      }),
    };
    const fault: Fault = { kind: 'crash', nodeId: 'svc', replica: 0 };
    fc.assert(
      fc.property(fc.integer({ min: 100, max: 8000 }), fc.integer({ min: 1, max: 500 }), (k, d) => {
        const sim = createSimulation(base);
        sim.advanceTo(4000, { maxEvents: k });
        const { atMs } = sim.inject(fault, d);
        sim.advanceTo(4000);
        const replay = runAll({
          ...base,
          scenario: { ...base.scenario, faults: [{ atMs, durationMs: d, fault }] },
        });
        expect(bytesEqual(sim.drainFrames().buffer, replay.frames)).toBe(true);
        expect(sim.summary()).toEqual(replay.summary);
      }),
      { numRuns: 40 },
    );
  });
});

/** client → lb → svc (3 replicas, 3 zones) with a fast deterministic service. */
function cluster(faults: ScheduledFault[], svc: object = {}, rps = 600): SimInput {
  return {
    seed: 'cluster',
    design: new DesignBuilder('cluster')
      .add('client', 'client')
      .add('loadBalancer', 'lb', {
        healthCheck: { intervalMs: 1000, unhealthyThreshold: 2, healthyThreshold: 2 },
      })
      .add('service', 'svc', {
        replicas: 3,
        zones: 3,
        workers: 16,
        queueCapacity: 1000,
        serviceTime: { kind: 'deterministic', valueMs: 5 },
        ...svc,
      })
      .connect('client', 'lb', { latencyMs: 1, timeoutMs: 1000 })
      .connect('lb', 'svc', { latencyMs: 1, timeoutMs: 1000 })
      .build(),
    scenario: scenario({
      durationMs: 20_000,
      warmupMs: 0,
      traffic: { shape: { kind: 'constant', rps } },
      faults,
    }),
  };
}

describe('fault effects', () => {
  it('crash aborts every resident call (queued, in service, waiting) with UNAVAILABLE', () => {
    // Hang first so calls pile up in the queue, then crash the replica.
    const s = runToCompletion(
      cluster([
        { atMs: 5000, durationMs: 1000, fault: { kind: 'hang', nodeId: 'svc', replica: 0 } },
        { atMs: 5500, durationMs: 1000, fault: { kind: 'crash', nodeId: 'svc', replica: 0 } },
      ]),
    );
    const svc = s.nodes[2]!;
    // ~500 ms of 1/3 of 600 rps were queued on the hung replica (plus up to 16 in service).
    expect(svc.aborted).toBeGreaterThan(80);
    expect(svc.aborted).toBeLessThan(120);
    expect(s.failuresByStatus.UNAVAILABLE).toBeGreaterThanOrEqual(svc.aborted);
    expect(svc.arrivals).toBe(svc.ok + svc.failed + svc.rejected + svc.aborted + svc.inSystemAtEnd);
  });

  it('a hung replica queues calls and fails health checks; recovery drains its queue', () => {
    const sim = createSimulation(
      cluster([
        { atMs: 3000, durationMs: 4000, fault: { kind: 'hang', nodeId: 'svc', replica: 1 } },
      ]),
    );
    sim.advanceTo(3500);
    expect(sim.replicaStates().nodes[2]!.replicas[1]!.queueLen).toBeGreaterThan(50);
    sim.advanceTo(20_000);
    const log = sim.drainLog();
    const unhealthy = log.find((e) => e.code === 'LB_MARK_UNHEALTHY')!;
    expect(unhealthy.t).toBe(5000); // probes at 4000 and 5000
    const healthy = log.find((e) => e.code === 'LB_MARK_HEALTHY')!;
    expect(healthy.t).toBe(9000); // recovered at 7000; passes at 8000 and 9000
    expect(sim.replicaStates().nodes[2]!.replicas[1]!.queueLen).toBe(0);
  });

  it('slow multiplies service time and still passes health checks (gray failure)', () => {
    const sim = createSimulation(
      cluster(
        [{ atMs: 0, fault: { kind: 'slow', nodeId: 'svc', replica: 'all', multiplier: 4 } }],
        {},
        100,
      ),
    );
    sim.advanceTo(20_000);
    expect(sim.summary().nodes[2]!.meanLatencyMs).toBeCloseTo(20, 6);
    expect(sim.drainLog().some((e) => e.code === 'LB_MARK_UNHEALTHY')).toBe(false);
  });

  it('errorRate fails about that fraction of calls (±2%, 5 seeds)', () => {
    let errors = 0;
    let done = 0;
    for (const seed of ['e1', 'e2', 'e3', 'e4', 'e5']) {
      const input = cluster(
        [{ atMs: 0, fault: { kind: 'errorRate', nodeId: 'svc', fraction: 0.2 } }],
        {},
        2000,
      );
      const s = runToCompletion({ ...input, seed });
      errors += s.failuresByStatus.ERROR;
      done += s.roots.ok + s.roots.failed;
    }
    expect(Math.abs(errors / done / 0.2 - 1)).toBeLessThan(0.02);
  });

  it('partition times out calls both ways, including responses already in flight', () => {
    const input = cluster(
      [{ atMs: 10_000, durationMs: 2000, fault: { kind: 'partition', edgeId: 'lb-svc' } }],
      { serviceTime: { kind: 'deterministic', valueMs: 50 } },
      200,
    );
    input.design.edges[1]!.config.latencyMs = 20;
    input.design.edges[1]!.config.timeoutMs = 300;
    const roots = collectRoots(input);
    const timedOut = roots.filter((r) => r.status === 'TIMEOUT');
    // Roots sent from 10 s − 71 ms (response or request still in flight) to 12 s time out.
    expect(timedOut.length).toBeGreaterThan(300); // ~2 s × 200 rps
    for (const r of timedOut) {
      expect(r.sentAt).toBeGreaterThan(10_000 - 1 - 20 - 50 - 20 - 1);
      expect(r.sentAt).toBeLessThan(12_000);
    }
    expect(roots.some((r) => r.status === 'OK' && r.sentAt > 12_100)).toBe(true);
  });

  it('zone outage crashes only that zone; regional components are immune (A6)', () => {
    const sim = createSimulation(
      cluster([{ atMs: 5000, durationMs: 5000, fault: { kind: 'zoneOutage', zone: 1 } }]),
    );
    sim.advanceTo(6000);
    const states = sim.replicaStates();
    expect(states.nodes[1]!.replicas.map((r) => r.state)).toEqual(['up']); // the LB
    expect(states.nodes[2]!.replicas.map((r) => r.state)).toEqual(['up', 'down', 'up']);
    sim.advanceTo(10_001);
    expect(sim.replicaStates().nodes[2]!.replicas.map((r) => r.state)).toEqual(['up', 'up', 'up']);
  });

  it('overlapping faults stack: a replica recovers only when the last one ends', () => {
    const sim = createSimulation(
      cluster([
        { atMs: 2000, durationMs: 4000, fault: { kind: 'crash', nodeId: 'svc', replica: 2 } },
        { atMs: 3000, durationMs: 5000, fault: { kind: 'zoneOutage', zone: 2 } },
      ]),
    );
    sim.advanceTo(7000);
    expect(sim.replicaStates().nodes[2]!.replicas[2]!.state).toBe('down');
    sim.advanceTo(8000);
    expect(sim.replicaStates().nodes[2]!.replicas[2]!.state).toBe('up');
  });

  it('live API: clear by equality, records, and invalid references', () => {
    const sim = createSimulation(cluster([]));
    sim.advanceTo(1000);
    const crash: Fault = { kind: 'crash', nodeId: 'svc', replica: 0 };
    const { id, atMs } = sim.inject({ ...crash });
    expect(atMs).toBe(1000);
    expect(sim.replicaStates().nodes[2]!.replicas[0]!.state).toBe('down');
    sim.advanceTo(1500);
    expect(sim.clearFault({ replica: 0, nodeId: 'svc', kind: 'crash' })).toBe(1500);
    expect(sim.clearFault(id)).toBeNull(); // already ended
    expect(sim.replicaStates().nodes[2]!.replicas[0]!.state).toBe('up');
    expect(sim.faults()).toEqual([
      { id, source: 'live', fault: crash, startMs: 1000, endMs: 1500 },
    ]);
    expect(() => sim.inject({ kind: 'crash', nodeId: 'nope', replica: 0 })).toThrow();
    expect(() => sim.inject({ kind: 'hang', nodeId: 'svc', replica: 3 })).toThrow();
    expect(() => sim.inject({ kind: 'partition', edgeId: 'nope' })).toThrow();
  });
});
