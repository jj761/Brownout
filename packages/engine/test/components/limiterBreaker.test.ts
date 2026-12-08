// Rate limiter and circuit breaker.
import { describe, expect, it } from 'vitest';
import { DesignBuilder, type ScheduledFault } from '@brownout/shared';
import { runToCompletion, type SimInput } from '../../src/index';
import { fullRun, scenario, sum } from '../helpers';
import { CB_CLOSED, CB_HALF_OPEN, CB_OPEN } from '../../src/components/circuitBreaker';

function behind(
  type: 'rateLimiter' | 'circuitBreaker',
  config: object,
  rps: number,
  faults: ScheduledFault[] = [],
  durationMs = 60_000,
): SimInput {
  return {
    seed: type,
    design: new DesignBuilder(type)
      .add('client', 'client')
      .add(type, 'gate', config)
      .add('service', 'svc', {
        replicas: 1,
        workers: 256,
        instanceType: 'large',
        queueCapacity: 100_000,
        serviceTime: { kind: 'exponential', meanMs: 2 },
      })
      .connect('client', 'gate', { latencyMs: 0 })
      .connect('gate', 'svc', { latencyMs: 0, timeoutMs: 500 })
      .build(),
    scenario: scenario({
      durationMs,
      warmupMs: 0,
      traffic: { shape: { kind: 'constant', rps } },
      faults,
    }),
  };
}

describe('rate limiter', () => {
  it('long-run throughput ≈ ratePerSec (±2%)', () => {
    const s = runToCompletion(behind('rateLimiter', { ratePerSec: 500, burst: 50 }, 2000));
    const passed = s.nodes[2]!.arrivals;
    expect(Math.abs(passed / (500 * 60 + 50) - 1)).toBeLessThan(0.02);
    expect(s.failuresByStatus.RATE_LIMITED).toBe(s.roots.failed);
  });

  it('the initial burst is honored', () => {
    // 20,000 rps against 100/s with a 1,000 burst: the first ~1,000 calls pass at once.
    const run = fullRun(behind('rateLimiter', { ratePerSec: 100, burst: 1000 }, 20_000, [], 2000));
    const svc = run.node('svc', 'arrivals');
    expect(svc[0]).toBeGreaterThan(995); // first 100 ms: the burst (+ ~10 refilled)
    expect(svc[0]).toBeLessThan(1015);
    expect(sum(svc.slice(1))).toBeLessThan(200); // then ~100/s
  });
});

describe('circuit breaker', () => {
  const cfg = {
    failureRateThreshold: 0.5,
    minimumCalls: 20,
    windowMs: 2000,
    openMs: 3000,
    halfOpenCalls: 5,
  };
  const burst: ScheduledFault[] = [
    { atMs: 10_000, durationMs: 5000, fault: { kind: 'errorRate', nodeId: 'svc', fraction: 1 } },
  ];

  it('opens on a failure burst, fails fast, half-opens after openMs, closes after successes', () => {
    const run = fullRun(behind('circuitBreaker', cfg, 500, burst, 30_000));
    const events = run.log.filter((e) => e.code.startsWith('CB_'));
    const first = events[0]!;
    expect(first.code).toBe('CB_OPEN');
    // Window holds ~1,000 OK calls from the 2 s before; it opens once failures reach half.
    expect(first.t).toBeGreaterThan(10_000);
    expect(first.t).toBeLessThan(12_100);
    // Trials keep failing until the fault ends at 15 s, then the breaker closes.
    const halfOpens = events.filter((e) => e.code === 'CB_HALF_OPEN');
    expect(halfOpens[0]!.t).toBeGreaterThanOrEqual(first.t + 3000);
    const closed = events.find((e) => e.code === 'CB_CLOSED')!;
    expect(closed.t).toBeGreaterThan(15_000);
    expect(closed.t).toBeLessThan(15_000 + 3000 + 100);
    // While open, the downstream sees almost nothing and roots fail CIRCUIT_OPEN.
    const svc = run.node('svc', 'arrivals');
    const openFrame = Math.ceil(first.t / 100) + 2;
    expect(svc[openFrame]).toBeLessThanOrEqual(5);
    expect(run.summary.failuresByStatus.CIRCUIT_OPEN).toBeGreaterThan(1000);
    // Frame extraA tracks the state.
    const state = run.node('gate', 'extraA');
    expect(state[50]).toBe(CB_CLOSED);
    expect(state[openFrame]).toBe(CB_OPEN);
    expect(state.slice(openFrame).some((v) => v === CB_HALF_OPEN)).toBe(true);
    expect(state[290]).toBe(CB_CLOSED);
    expect(run.node('gate', 'extraB')[50]).toBe(0);
  });

  it('does not open below minimumCalls', () => {
    const s = runToCompletion(
      behind('circuitBreaker', { ...cfg, minimumCalls: 100_000 }, 500, burst, 30_000),
    );
    expect(s.failuresByStatus.CIRCUIT_OPEN).toBe(0);
  });
});
