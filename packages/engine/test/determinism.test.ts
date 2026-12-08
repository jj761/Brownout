import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createSimulation, type SimInput } from '../src/index';
import { createSimulation as createWithHooks } from '../src/simulation';
import { makeNode } from '@brownout/shared';
import { bytesEqual, concatFrames, stationInput } from './helpers';

const SPEC = {
  rps: 2000,
  workers: 4,
  queueCapacity: 50,
  serviceTime: { kind: 'lognormal', meanMs: 1.8, p99Ms: 9 } as const,
  durationMs: 10_000,
  warmupMs: 1000,
};

function runOneShot(input: SimInput) {
  const sim = createSimulation(input);
  sim.advanceTo(input.scenario.durationMs);
  return { frames: sim.drainFrames().buffer, summary: sim.summary() };
}

describe('determinism', () => {
  it('same input → byte-identical frames and deep-equal summary', () => {
    const a = runOneShot(stationInput(SPEC, 'alpha'));
    const b = runOneShot(stationInput(SPEC, 'alpha'));
    expect(a.frames.length).toBeGreaterThan(0);
    expect(bytesEqual(a.frames, b.frames)).toBe(true);
    expect(a.summary).toEqual(b.summary);
  });

  it('a different seed → a different run', () => {
    const a = runOneShot(stationInput(SPEC, 'alpha'));
    const b = runOneShot(stationInput(SPEC, 'beta'));
    expect(bytesEqual(a.frames, b.frames)).toBe(false);
    expect(a.summary.roots.sent).not.toBe(b.summary.roots.sent);
  });

  it('chunked advanceTo (1,000 random steps) equals one shot, even with summaries mid-run', () => {
    const input = stationInput(SPEC, 'chunks');
    const reference = runOneShot(input);
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: 0.001, max: 1, noNaN: true }), {
          minLength: 999,
          maxLength: 999,
        }),
        (weights) => {
          const sim = createSimulation(input);
          const total = weights.reduce((a, b) => a + b, 0);
          const batches = [];
          let acc = 0;
          for (const w of weights) {
            acc += w;
            sim.advanceTo((acc / total) * SPEC.durationMs * 0.999);
            batches.push(sim.drainFrames());
            sim.summary(); // must not perturb the run
          }
          sim.advanceTo(SPEC.durationMs);
          batches.push(sim.drainFrames());
          expect(sim.isFinished()).toBe(true);
          expect(bytesEqual(concatFrames(batches), reference.frames)).toBe(true);
          expect(sim.summary()).toEqual(reference.summary);
        },
      ),
      { numRuns: 3 },
    );
  });

  it('pausing on event and wall-clock budgets does not change the run', () => {
    const input = stationInput(SPEC, 'budget');
    const reference = runOneShot(input);

    const byEvents = createSimulation(input);
    const b1 = [];
    while (!byEvents.isFinished()) {
      const r = byEvents.advanceTo(SPEC.durationMs, { maxEvents: 777 });
      expect(r.eventsProcessed).toBeLessThanOrEqual(777);
      b1.push(byEvents.drainFrames());
    }
    expect(bytesEqual(concatFrames(b1), reference.frames)).toBe(true);
    expect(byEvents.summary()).toEqual(reference.summary);

    let fakeClock = 0;
    const byWall = createSimulation(input);
    const b2 = [];
    let pauses = 0;
    while (!byWall.isFinished()) {
      const r = byWall.advanceTo(SPEC.durationMs, { maxWallMs: 3, now: () => fakeClock++ });
      if (!r.reachedTarget) pauses++;
      b2.push(byWall.drainFrames());
    }
    expect(pauses).toBeGreaterThan(10);
    expect(bytesEqual(concatFrames(b2), reference.frames)).toBe(true);
    expect(byWall.summary()).toEqual(reference.summary);
  });

  it('collecting frames or not leaves the summary unchanged', () => {
    const a = runOneShot(stationInput(SPEC, 'frames'));
    const b = runOneShot({ ...stationInput(SPEC, 'frames'), options: { collectFrames: false } });
    expect(b.frames.length).toBe(0);
    expect(b.summary).toEqual(a.summary);
  });

  it('common random numbers: an unconnected node does not shift root arrival times', () => {
    const base = stationInput(SPEC, 'crn');
    const withIsland: SimInput = {
      ...base,
      design: {
        ...base.design,
        nodes: [...base.design.nodes, makeNode('service', 'island', 'island')],
      },
    };
    const record = (input: SimInput) => {
      const times: number[] = [];
      createWithHooks(input, { onRoot: (t) => times.push(t) }).advanceTo(SPEC.durationMs);
      return times;
    };
    const a = record(base);
    expect(a.length).toBeGreaterThan(10_000);
    expect(record(withIsland)).toEqual(a);
  });
});
