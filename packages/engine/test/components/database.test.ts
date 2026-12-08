// Database (amendment A7): routing, contention, failover.
import { describe, expect, it } from 'vitest';
import {
  DesignBuilder,
  type DeepPartial,
  type DatabaseConfig,
  type ScheduledFault,
} from '@brownout/shared';
import { runToCompletion, type SimInput } from '../../src/index';
import { collectRoots, fullRun, scenario } from '../helpers';

function dbInput(
  db: DeepPartial<DatabaseConfig>,
  opts: { readRatio?: number; rps?: number; faults?: ScheduledFault[]; seed?: string } = {},
): SimInput {
  return {
    seed: opts.seed ?? 'db',
    design: new DesignBuilder('db')
      .add('client', 'client')
      .add('database', 'db', { instanceType: 'large', workers: 50, queueCapacity: 10_000, ...db })
      .connect('client', 'db', { latencyMs: 0 })
      .build(),
    scenario: scenario({
      durationMs: 20_000,
      warmupMs: 0,
      traffic: {
        shape: { kind: 'constant', rps: opts.rps ?? 1000 },
        readRatio: opts.readRatio ?? 0.8,
      },
      faults: opts.faults ?? [],
    }),
  };
}

describe('database', () => {
  it('writes go to the primary, reads spread over the read pool', () => {
    // Replicas only: with readsFromPrimary off, the primary serves exactly the writes.
    const sim = fullRun(dbInput({ readReplicas: 2, readsFromPrimary: false }));
    const total = sim.summary.nodes[1]!.arrivals;
    // Per-replica counts are not in the summary; the primary's share shows in latency
    // of writes vs reads instead. Check via a write-only and a read-only run.
    expect(total).toBeGreaterThan(19_000);
    const writesOnly = runToCompletion(dbInput({ readReplicas: 2 }, { readRatio: 0 }));
    const readsOnly = runToCompletion(
      dbInput({ readReplicas: 2, readsFromPrimary: false }, { readRatio: 1 }),
    );
    // Writes all hit one station; reads are spread over two, so their utilization is lower.
    expect(writesOnly.nodes[1]!.maxUtilization).toBeGreaterThan(readsOnly.nodes[1]!.maxUtilization);
  });

  it('read routing: round-robin over replicas (+ primary when readsFromPrimary)', () => {
    // Crash the primary: reads keep succeeding only if they never need it.
    const crashPrimary: ScheduledFault[] = [
      { atMs: 0, fault: { kind: 'crash', nodeId: 'db', replica: 0 } },
    ];
    const replicasOnly = runToCompletion(
      dbInput({ readReplicas: 2, readsFromPrimary: false }, { readRatio: 1, faults: crashPrimary }),
    );
    expect(replicasOnly.roots.failed).toBe(0);
    // With the primary in the pool, the router skips the down station while others are up.
    const withPrimary = runToCompletion(
      dbInput({ readReplicas: 2, readsFromPrimary: true }, { readRatio: 1, faults: crashPrimary }),
    );
    expect(withPrimary.roots.failed).toBe(0);
    // A lone primary takes every read.
    const alone = runToCompletion(
      dbInput({ readReplicas: 0 }, { readRatio: 1, faults: crashPrimary }),
    );
    expect(alone.roots.ok).toBe(0);
  });

  it('contention multiplies service time by 1 + α·u² (u = busy/workers after start)', () => {
    const det = { kind: 'deterministic', valueMs: 10 } as const;
    // Light load on 2 workers: a call runs alone (u = 1/2) or overlaps one other (u = 2/2).
    for (const alpha of [0, 1, 4]) {
      const roots = collectRoots(
        dbInput({ workers: 2, readTime: det, writeTime: det, contentionAlpha: alpha }, { rps: 10 }),
      );
      const ok = roots.filter((r) => r.status === 'OK');
      const near = (v: number) => ok.filter((r) => Math.abs(r.latency - v) < 1e-6).length;
      const solo = near(10 * (1 + alpha / 4));
      const pair = alpha === 0 ? 0 : near(10 * (1 + alpha));
      expect(solo / ok.length, `alpha ${alpha}`).toBeGreaterThan(0.7);
      expect((solo + pair) / ok.length, `alpha ${alpha}`).toBeGreaterThan(0.95);
    }
    // Under load, mean latency grows with α.
    const mean = (alpha: number) =>
      runToCompletion(dbInput({ workers: 20, contentionAlpha: alpha }, { rps: 2500 })).latency
        .mean!;
    expect(mean(2)).toBeGreaterThan(mean(0) * 1.3);
  });

  it('failover promotes the lowest-index UP replica after the delay; writes fail meanwhile', () => {
    const run = fullRun(
      dbInput(
        { readReplicas: 2, failover: { enabled: true, delayMs: 3000 } },
        {
          readRatio: 0.5,
          faults: [
            { atMs: 5000, durationMs: 8000, fault: { kind: 'crash', nodeId: 'db', replica: 0 } },
          ],
        },
      ),
    );
    const failover = run.log.find((e) => e.code === 'FAILOVER')!;
    expect(failover.t).toBe(8000);
    expect(failover.message).toContain('replica 1 promoted');
    const primary = run.node('db', 'extraA');
    expect(primary[45]).toBe(0);
    expect(primary[85]).toBe(1);
    expect(primary[190]).toBe(1); // the old primary rejoins as a read replica
    const failed = run.global('rootsFailed');
    const during = failed.slice(55, 75).reduce((a, b) => a + b, 0); // 5.5–7.5 s
    const after = failed.slice(85, 125).reduce((a, b) => a + b, 0); // 8.5–12.5 s
    expect(during).toBeGreaterThan(0.9 * 0.5 * 1000 * 2); // half the traffic are writes
    expect(after).toBe(0);
  });

  it('without failover, writes fail until the primary recovers', () => {
    const s = runToCompletion(
      dbInput(
        { readReplicas: 1 },
        {
          readRatio: 0.5,
          faults: [
            { atMs: 5000, durationMs: 4000, fault: { kind: 'crash', nodeId: 'db', replica: 0 } },
          ],
        },
      ),
    );
    const expected = 0.5 * 1000 * 4; // writes for 4 s
    expect(s.failuresByStatus.UNAVAILABLE).toBeGreaterThan(expected * 0.9);
    expect(s.failuresByStatus.UNAVAILABLE).toBeLessThan(expected * 1.1 + 50);
  });
});
