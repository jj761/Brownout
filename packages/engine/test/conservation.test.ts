import { describe, expect, it } from 'vitest';
import type { RunSummary } from '@brownout/shared';
import { createSimulation, runToCompletion } from '../src/index';
import { stationInput } from './helpers';

function expectConserved(s: RunSummary) {
  expect(s.roots.sent).toBe(s.roots.ok + s.roots.failed + s.roots.unfinished);
  for (const n of s.nodes) {
    expect(n.arrivals, n.id).toBe(n.ok + n.failed + n.rejected + n.aborted + n.inSystemAtEnd);
  }
}

describe('conservation', () => {
  it('holds for an overloaded station with rejections', () => {
    const s = runToCompletion(
      stationInput({
        rps: 1500,
        workers: 1,
        queueCapacity: 20,
        serviceTime: { kind: 'exponential', meanMs: 1 },
        durationMs: 20_000,
        warmupMs: 1000,
      }),
    );
    expect(s.nodes[1]!.rejected).toBeGreaterThan(1000);
    expect(s.failuresByStatus.REJECTED).toBe(s.nodes[1]!.rejected);
    expectConserved(s);
  });

  it('holds mid-run, every 997 ms', () => {
    const input = stationInput({
      rps: 900,
      workers: 2,
      serviceTime: { kind: 'lognormal', meanMs: 2, p99Ms: 12 },
      durationMs: 20_000,
      warmupMs: 1000,
    });
    const sim = createSimulation(input);
    for (let t = 997; t < 20_000; t += 997) {
      sim.advanceTo(t);
      expectConserved(sim.summary());
    }
  });

  it('counts timeouts, late responses and deadline-expired drops', () => {
    const input = stationInput({
      rps: 1200,
      workers: 1,
      serviceTime: { kind: 'exponential', meanMs: 1 },
      durationMs: 20_000,
      warmupMs: 1000,
    });
    input.design.edges[0]!.config.timeoutMs = 20;
    const plain = runToCompletion(input);
    expect(plain.failuresByStatus.TIMEOUT).toBeGreaterThan(100);
    expect(plain.lateResponses).toBeGreaterThan(100);
    expect(plain.expiredDropped).toBe(0);
    expectConserved(plain);

    const svc = input.design.nodes[1]!;
    if (svc.type !== 'service') throw new Error('fixture');
    svc.config.deadlinePropagation = true;
    const withDeadline = runToCompletion(input);
    expect(withDeadline.expiredDropped).toBeGreaterThan(100);
    expectConserved(withDeadline);
  });
});
