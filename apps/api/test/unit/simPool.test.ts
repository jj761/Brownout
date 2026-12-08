import type { SimInput } from '@brownout/engine';
import { defaultScenario, DesignBuilder } from '@brownout/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { SimCancelledError, SimPool, SimRunError, SimTimeoutError } from '../../src/sim/pool';

function input(rps: number, durationMs: number): SimInput {
  return {
    seed: 'pool',
    design: new DesignBuilder('pool')
      .add('client', 'client')
      .add('service', 'svc', { replicas: 2, workers: 16 })
      .connect('client', 'svc')
      .build(),
    scenario: {
      ...defaultScenario(),
      durationMs,
      warmupMs: 0,
      traffic: { ...defaultScenario().traffic, shape: { kind: 'constant', rps } },
    },
  };
}

let pool: SimPool | null = null;
afterEach(async () => {
  await pool?.close();
  pool = null;
});

describe('SimPool', () => {
  it('runs simulations in worker threads, matching the requested design', async () => {
    pool = new SimPool({ size: 2, wallTimeoutMs: 60_000 });
    const [a, b] = await Promise.all([pool.run(input(100, 5000)), pool.run(input(200, 5000))]);
    expect(a.roots.ok).toBeGreaterThan(400);
    expect(b.roots.ok).toBeGreaterThan(a.roots.ok);
    // Deterministic: the same input gives the same summary.
    expect(await pool.run(input(100, 5000))).toEqual(a);
  }, 60_000);

  it('reports the event limit as a run error', async () => {
    pool = new SimPool({ size: 1, wallTimeoutMs: 60_000, maxEvents: 1000 });
    const err = await pool.run(input(1000, 60_000)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SimRunError);
    expect((err as Error).name).toBe('SimLimitError');
  }, 60_000);

  it('kills a run that exceeds the wall-clock limit and keeps serving', async () => {
    // Long enough for a tiny run on a busy machine, far too short for the slow one.
    pool = new SimPool({ size: 1, wallTimeoutMs: 2000 });
    const slow = pool.run(input(50_000, 600_000));
    const next = pool.run(input(10, 1000));
    await expect(slow).rejects.toBeInstanceOf(SimTimeoutError);
    expect((await next).roots.ok).toBeGreaterThan(0);
  }, 60_000);

  it('cancels queued and running work when its signal aborts', async () => {
    pool = new SimPool({ size: 1, wallTimeoutMs: 60_000 });
    const abort = new AbortController();
    const running = pool.run(input(50_000, 600_000), { signal: abort.signal });
    const queued = pool.run(input(10, 1000), { signal: abort.signal });
    const other = pool.run(input(10, 1000));
    const runningErr = expect(running).rejects.toBeInstanceOf(SimCancelledError);
    const queuedErr = expect(queued).rejects.toBeInstanceOf(SimCancelledError);
    await new Promise((r) => setTimeout(r, 200));
    abort.abort();
    await runningErr;
    await queuedErr;
    // The pool replaced the killed worker and carries on with other work.
    expect((await other).roots.ok).toBeGreaterThan(0);
    await expect(pool.run(input(10, 1000), { signal: abort.signal })).rejects.toBeInstanceOf(
      SimCancelledError,
    );
  }, 60_000);

  it('rejects queued work when closed', async () => {
    const p = new SimPool({ size: 1, wallTimeoutMs: 60_000 });
    const running = expect(p.run(input(50_000, 600_000))).rejects.toThrow(/closed/);
    const queued = expect(p.run(input(10, 1000))).rejects.toThrow(/closed/);
    await p.close();
    await running;
    await queued;
    await expect(p.run(input(10, 1000))).rejects.toThrow(/closed/);
  });
});
