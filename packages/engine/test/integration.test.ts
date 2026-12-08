import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { RunSummary } from '@brownout/shared';
import { createSimulation, runToCompletion, type SimInput } from '../src/index';
import { fullDesignInput } from './fullDesign';
import { bytesEqual, concatFrames } from './helpers';

function expectConserved(s: RunSummary) {
  expect(s.roots.sent).toBe(s.roots.ok + s.roots.failed + s.roots.unfinished);
  for (const n of s.nodes) {
    expect(n.arrivals, n.id).toBe(n.ok + n.failed + n.rejected + n.aborted + n.inSystemAtEnd);
  }
}

function runChunked(input: SimInput, steps: number[]) {
  const sim = createSimulation(input);
  const batches = [];
  let t = 0;
  for (const s of steps) {
    t += s;
    sim.advanceTo(t);
    batches.push(sim.drainFrames());
  }
  sim.advanceTo(input.scenario.durationMs);
  batches.push(sim.drainFrames());
  return { frames: concatFrames(batches), summary: sim.summary() };
}

describe('every component together, under faults', () => {
  const input = fullDesignInput();
  const reference = runChunked(input, []);

  it('exercises every component and keeps conservation', () => {
    const s = reference.summary;
    expectConserved(s);
    for (const n of s.nodes) {
      if (n.type !== 'client') expect(n.arrivals, n.id).toBeGreaterThan(100);
    }
    const byId = Object.fromEntries(s.nodes.map((n) => [n.id, n]));
    expect(byId.api!.aborted).toBeGreaterThan(0); // crash aborted resident calls
    expect(byId.cache!.hitRatio).toBeGreaterThan(0.3);
    expect(byId.mq!.queue!.delivered).toBeGreaterThan(100);
    expect(byId.rl!.failed).toBeGreaterThan(0); // RATE_LIMITED during the ramp peak
    expect(s.failuresByStatus.RATE_LIMITED).toBeGreaterThan(0);
    expect(s.retriesTotal).toBeGreaterThan(0);
    expect(s.roots.ok).toBeGreaterThan(s.roots.sent * 0.5);
  });

  it('is deterministic and chunking-invariant', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 900 }), { maxLength: 40 }), (steps) => {
        const run = runChunked(input, steps);
        expect(bytesEqual(run.frames, reference.frames)).toBe(true);
        expect(run.summary).toEqual(reference.summary);
      }),
      { numRuns: 15 },
    );
  });

  it('a different seed gives a different run', () => {
    const other = runToCompletion(fullDesignInput('other'));
    expect(other.roots.ok).not.toBe(reference.summary.roots.ok);
  });

  it('tracing and frame collection are observational', () => {
    const traced = createSimulation(fullDesignInput('full', { traceEvery: 3 }));
    traced.advanceTo(6000);
    const hops = traced.drainTraces();
    traced.setTraceEvery(1);
    traced.advanceTo(12_000);
    expect(hops.length).toBeGreaterThan(1000);
    expect(hops.every((h) => h.rootId % 3 === 0)).toBe(true);
    expect(bytesEqual(traced.drainFrames().buffer, reference.frames)).toBe(true);
    expect(traced.summary()).toEqual(reference.summary);

    const noFrames = runToCompletion(fullDesignInput('full', { collectFrames: false }));
    expect(noFrames).toEqual(reference.summary);
  });

  it('logs fault, failover, breaker and health-check transitions', () => {
    const sim = createSimulation(input);
    sim.advanceTo(input.scenario.durationMs);
    const codes = new Set(sim.drainLog().map((e) => e.code));
    for (const code of [
      'FAULT_START',
      'FAULT_END',
      'FAILOVER',
      'LB_MARK_UNHEALTHY',
      'LB_MARK_HEALTHY',
      'CB_OPEN',
    ]) {
      expect(codes, code).toContain(code);
    }
  });
});
