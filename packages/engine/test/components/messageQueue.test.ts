// Message queue (amendment A12).
import { describe, expect, it } from 'vitest';
import {
  DesignBuilder,
  type DeepPartial,
  type MessageQueueConfig,
  type ScheduledFault,
} from '@brownout/shared';
import type { SimInput } from '../../src/index';
import { fullRun, scenario } from '../helpers';

function mqInput(
  mq: DeepPartial<MessageQueueConfig>,
  opts: {
    rps?: number;
    shape?: SimInput['scenario']['traffic']['shape'];
    consumerMs?: number;
    faults?: ScheduledFault[];
    durationMs?: number;
  } = {},
): SimInput {
  return {
    seed: 'mq',
    design: new DesignBuilder('mq')
      .add('client', 'client')
      .add('messageQueue', 'mq', mq)
      .add('service', 'consumer', {
        replicas: 1,
        workers: 256,
        instanceType: 'large',
        serviceTime: { kind: 'deterministic', valueMs: opts.consumerMs ?? 10 },
      })
      .connect('client', 'mq', { latencyMs: 0 })
      .connect('mq', 'consumer', { latencyMs: 0, timeoutMs: 5000 })
      .build(),
    scenario: scenario({
      durationMs: opts.durationMs ?? 30_000,
      warmupMs: 0,
      traffic: { shape: opts.shape ?? { kind: 'constant', rps: opts.rps ?? 1000 } },
      faults: opts.faults ?? [],
    }),
  };
}

describe('message queue', () => {
  it('ack latency stays flat while the backlog grows; consumers bound concurrency', () => {
    // 10 consumers × 10 ms = 1,000 msg/s capacity; offered 1,500/s → backlog grows 500/s.
    const run = fullRun(mqInput({ consumers: 10 }, { rps: 1500 }));
    expect(run.summary.latency.p99).toBeCloseTo(1, 6); // enqueueTime: deterministic 1 ms
    const backlog = run.node('mq', 'extraA');
    expect(backlog[99]!).toBeGreaterThan(4000); // ~500/s × 10 s
    expect(backlog[299]!).toBeGreaterThan(backlog[99]! * 2.5);
    const inFlight = run.node('consumer', 'inFlight');
    expect(Math.max(...inFlight)).toBe(10);
    const age = run.node('mq', 'extraB');
    expect(age[299]!).toBeGreaterThan(age[99]!);
    expect(run.summary.nodes[1]!.queue!.delivered).toBeGreaterThan(28_000);
  });

  it('failed deliveries are redelivered, then dead-lettered after maxDeliveries', () => {
    const run = fullRun(
      mqInput(
        { consumers: 50, maxDeliveries: 3, redeliveryDelayMs: 100 },
        {
          rps: 200,
          faults: [{ atMs: 0, fault: { kind: 'errorRate', nodeId: 'consumer', fraction: 1 } }],
        },
      ),
    );
    const q = run.summary.nodes[1]!.queue!;
    const enqueued = run.summary.nodes[1]!.ok;
    expect(q.delivered).toBe(0);
    // Every message is tried 3 times (minus those still cycling at the end).
    expect(q.deadLettered).toBeGreaterThan(enqueued - 200);
    const consumerCalls = run.summary.nodes[2]!.arrivals;
    expect(consumerCalls).toBeGreaterThanOrEqual(3 * q.deadLettered);
    expect(consumerCalls).toBeLessThanOrEqual(3 * enqueued);
  });

  it('a full backlog rejects producers and logs at most once per 5 s', () => {
    const run = fullRun(mqInput({ consumers: 1, maxBacklog: 500 }, { rps: 1000 }));
    expect(run.summary.failuresByStatus.REJECTED).toBeGreaterThan(20_000);
    const full = run.log.filter((e) => e.code === 'QUEUE_BACKLOG_FULL');
    expect(full.length).toBe(6); // ~0.5 s, then every 5 s until 30 s
    for (let i = 1; i < full.length; i++) {
      expect(full[i]!.t - full[i - 1]!.t).toBeGreaterThanOrEqual(5000);
    }
  });

  it('the backlog survives a crash; deliveries stop while down and resume after', () => {
    // 5 consumers × 10 ms = 500 msg/s. 1,000/s builds a backlog, the crash freezes it,
    // then 200/s lets it drain at 300/s.
    const run = fullRun(
      mqInput(
        { consumers: 5 },
        {
          shape: {
            kind: 'steps',
            steps: [
              { atMs: 0, rps: 1000 },
              { atMs: 15_000, rps: 200 },
            ],
          },
          durationMs: 40_000,
          faults: [
            { atMs: 10_000, durationMs: 5000, fault: { kind: 'crash', nodeId: 'mq', replica: 0 } },
          ],
        },
      ),
    );
    const consumer = run.node('consumer', 'arrivals');
    const backlog = run.node('mq', 'extraA');
    expect(backlog[99]!).toBeGreaterThan(4500);
    expect(consumer[120]).toBe(0); // 12 s: down, nothing delivered
    expect(backlog[140]).toBe(backlog[100]); // durable and frozen while down
    expect(consumer[160]).toBe(50); // 16 s: delivering at full consumer speed again
    expect(run.summary.failuresByStatus.UNAVAILABLE).toBeGreaterThan(4500); // producers refused
    expect(backlog[395]).toBe(0); // drained by the end
    // The last message before the crash waits ~5 s down + ~10 s of backlog ahead of it.
    expect(run.summary.nodes[1]!.queue!.maxMessageAgeMs).toBeGreaterThan(12_000);
  });
});
