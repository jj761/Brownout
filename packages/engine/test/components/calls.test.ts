// Calls: retries and backoff, timeouts and late responses, fan-out.
import { describe, expect, it } from 'vitest';
import {
  DesignBuilder,
  type DeepPartial,
  type EdgeConfig,
  type ServiceConfig,
} from '@brownout/shared';
import {
  BACKOFF_EXPONENTIAL,
  BACKOFF_FIXED,
  BACKOFF_NONE,
  JITTER_EQUAL,
  JITTER_FULL,
  JITTER_NONE,
} from '../../src/core/constants';
import { retryDelay } from '../../src/model/calls';
import { runToCompletion, type SimInput } from '../../src/index';
import { collectRoots, scenario } from '../helpers';

const fixed = (u: number) => ({ next: () => u });
/** Latencies are differences of float sim times: compare them at 1e-6 ms. */
const ms = (v: number) => Math.round(v * 1e6) / 1e6;
const DET1 = { kind: 'deterministic', valueMs: 1 } as const;

/** client → svc, zero latency, deterministic 1 ms service. */
function single(
  edge: DeepPartial<EdgeConfig>,
  svc: DeepPartial<ServiceConfig> = {},
  rps = 200,
  faults: SimInput['scenario']['faults'] = [],
): SimInput {
  return {
    seed: 'calls',
    design: new DesignBuilder('single')
      .add('client', 'client')
      .add('service', 'svc', {
        replicas: 1,
        workers: 64,
        instanceType: 'medium',
        serviceTime: DET1,
        ...svc,
      })
      .connect('client', 'svc', { latencyMs: 0, ...edge })
      .build(),
    scenario: scenario({
      durationMs: 20_000,
      warmupMs: 0,
      traffic: { shape: { kind: 'constant', rps }, readRatio: 1 },
      faults,
    }),
  };
}

describe('retry backoff formulas', () => {
  const p = (backoff: number, jitter: number) => ({ backoff, jitter, baseMs: 100, maxMs: 1000 });

  it('none, fixed and capped exponential', () => {
    expect(retryDelay(p(BACKOFF_NONE, JITTER_FULL), 3, fixed(0.5))).toBe(0);
    expect(retryDelay(p(BACKOFF_FIXED, JITTER_NONE), 1, fixed(0.5))).toBe(100);
    expect(retryDelay(p(BACKOFF_FIXED, JITTER_NONE), 4, fixed(0.5))).toBe(100);
    const exp = [1, 2, 3, 4, 5, 6].map((n) =>
      retryDelay(p(BACKOFF_EXPONENTIAL, JITTER_NONE), n, fixed(0.5)),
    );
    expect(exp).toEqual([100, 200, 400, 800, 1000, 1000]);
  });

  it('full and equal jitter scale the draw', () => {
    expect(retryDelay(p(BACKOFF_EXPONENTIAL, JITTER_FULL), 3, fixed(0.25))).toBe(100);
    expect(retryDelay(p(BACKOFF_EXPONENTIAL, JITTER_EQUAL), 3, fixed(0.25))).toBe(250);
    expect(retryDelay(p(BACKOFF_EXPONENTIAL, JITTER_EQUAL), 3, fixed(0))).toBe(200);
  });

  it('draws nothing when not jittering', () => {
    const stream = {
      next: () => {
        throw new Error('drew');
      },
    };
    expect(retryDelay(p(BACKOFF_FIXED, JITTER_NONE), 2, stream)).toBe(100);
    expect(retryDelay(p(BACKOFF_NONE, JITTER_FULL), 2, stream)).toBe(0);
  });
});

describe('retries in a run', () => {
  const allErrors = [
    { atMs: 0, fault: { kind: 'errorRate', nodeId: 'svc', fraction: 1 } } as const,
  ];

  it('maxAttempts is honored and every attempt reaches the callee', () => {
    const s = runToCompletion(
      single(
        { retry: { maxAttempts: 3, backoff: 'none', retryOn: ['ERROR'] } },
        {},
        200,
        allErrors,
      ),
    );
    const done = s.roots.ok + s.roots.failed;
    expect(s.roots.ok).toBe(0);
    expect(s.failuresByStatus.ERROR).toBe(s.roots.failed);
    expect(s.retriesTotal).toBeGreaterThanOrEqual(2 * done);
    expect(s.retriesTotal).toBeLessThanOrEqual(2 * s.roots.sent);
    expect(s.nodes[1]!.arrivals).toBeGreaterThanOrEqual(3 * done);
    expect(s.nodes[1]!.arrivals).toBeLessThanOrEqual(3 * s.roots.sent);
  });

  it('statuses outside retryOn are not retried', () => {
    const s = runToCompletion(
      single(
        { retry: { maxAttempts: 3, backoff: 'none', retryOn: ['TIMEOUT'] } },
        {},
        200,
        allErrors,
      ),
    );
    expect(s.retriesTotal).toBe(0);
    expect(s.nodes[1]!.arrivals).toBe(s.roots.sent);
  });

  it('successful retries add exactly the backoff to latency', () => {
    const half = [{ atMs: 0, fault: { kind: 'errorRate', nodeId: 'svc', fraction: 0.5 } } as const];
    const fixedRoots = collectRoots(
      single(
        { retry: { maxAttempts: 3, backoff: 'fixed', baseMs: 50, retryOn: ['ERROR'] } },
        {},
        200,
        half,
      ),
    );
    const okFixed = new Set(fixedRoots.filter((r) => r.status === 'OK').map((r) => ms(r.latency)));
    expect([...okFixed].sort((a, b) => a - b)).toEqual([1, 52, 103]);

    const expRoots = collectRoots(
      single(
        {
          retry: {
            maxAttempts: 3,
            backoff: 'exponential',
            baseMs: 50,
            maxMs: 80,
            retryOn: ['ERROR'],
          },
        },
        {},
        200,
        half,
      ),
    );
    const okExp = new Set(expRoots.filter((r) => r.status === 'OK').map((r) => ms(r.latency)));
    expect([...okExp].sort((a, b) => a - b)).toEqual([1, 52, 133]); // 50, then min(80, 100)
  });

  it('full jitter keeps each delay within [0, d)', () => {
    const half = [{ atMs: 0, fault: { kind: 'errorRate', nodeId: 'svc', fraction: 0.5 } } as const];
    const roots = collectRoots(
      single(
        {
          retry: {
            maxAttempts: 2,
            backoff: 'fixed',
            baseMs: 50,
            jitter: 'full',
            retryOn: ['ERROR'],
          },
        },
        {},
        200,
        half,
      ),
    );
    const retried = roots.filter((r) => r.status === 'OK' && ms(r.latency) > 1);
    expect(retried.length).toBeGreaterThan(500);
    for (const r of retried) {
      expect(ms(r.latency)).toBeGreaterThanOrEqual(2);
      expect(r.latency).toBeLessThan(52);
    }
    const mean = retried.reduce((a, r) => a + r.latency - 2, 0) / retried.length;
    expect(mean).toBeGreaterThan(22);
    expect(mean).toBeLessThan(28);
  });
});

describe('timeouts', () => {
  it('late responses are counted and ignored', () => {
    const s = runToCompletion(
      single({ timeoutMs: 20 }, { serviceTime: { kind: 'deterministic', valueMs: 30 } }, 100),
    );
    expect(s.roots.ok).toBe(0);
    expect(s.failuresByStatus.TIMEOUT).toBe(s.roots.failed);
    // Every served call answers after its caller gave up (minus those cut by the run end).
    expect(s.lateResponses).toBeGreaterThan(s.roots.failed - 10);
    expect(s.lateResponses).toBeLessThanOrEqual(s.roots.failed);
  });

  it('a timeout of exactly the service time still times out (timeout fires first)', () => {
    const roots = collectRoots(single({ timeoutMs: 1 }, {}, 50));
    expect(roots.every((r) => r.status === 'TIMEOUT' && r.latency === 1)).toBe(true);
  });
});

describe('fan-out', () => {
  function fanout(mode: 'sequential' | 'parallel', aErrors = false): SimInput {
    const det = (v: number) => ({ kind: 'deterministic', valueMs: v }) as const;
    return {
      seed: 'fan',
      design: new DesignBuilder('fan')
        .add('client', 'client')
        .add('service', 'svc', {
          replicas: 1,
          workers: 256,
          instanceType: 'large',
          serviceTime: det(1),
          callMode: mode,
        })
        .add('service', 'a', {
          replicas: 1,
          workers: 64,
          instanceType: 'medium',
          serviceTime: det(10),
        })
        .add('service', 'b', {
          replicas: 1,
          workers: 64,
          instanceType: 'medium',
          serviceTime: det(20),
        })
        .connect('client', 'svc', { latencyMs: 0 })
        .connect('svc', 'a', { latencyMs: 0 })
        .connect('svc', 'b', { latencyMs: 0 })
        .build(),
      scenario: scenario({
        durationMs: 5000,
        warmupMs: 0,
        traffic: { shape: { kind: 'constant', rps: 100 }, readRatio: 1 },
        faults: aErrors
          ? [{ atMs: 0, fault: { kind: 'errorRate', nodeId: 'a', fraction: 1 } }]
          : [],
      }),
    };
  }

  it('sequential adds child latencies; parallel takes the slowest', () => {
    const seq = collectRoots(fanout('sequential'));
    expect(new Set(seq.map((r) => ms(r.latency)))).toEqual(new Set([31]));
    const par = collectRoots(fanout('parallel'));
    expect(new Set(par.map((r) => ms(r.latency)))).toEqual(new Set([21]));
  });

  it('sequential fails fast; parallel waits for all and reports the first failure', () => {
    const seq = runToCompletion(fanout('sequential', true));
    expect(seq.failuresByStatus.ERROR).toBe(seq.roots.failed);
    expect(seq.nodes[3]!.arrivals).toBe(0); // b is never called
    const par = runToCompletion(fanout('parallel', true));
    expect(par.failuresByStatus.ERROR).toBe(par.roots.failed);
    expect(par.nodes[3]!.arrivals).toBe(par.nodes[2]!.arrivals);
    const parRoots = collectRoots(fanout('parallel', true));
    expect(new Set(parRoots.map((r) => ms(r.latency)))).toEqual(new Set([21]));
  });

  it('callProbability and appliesTo select the calls (±2%)', () => {
    const input: SimInput = {
      seed: 'prob',
      design: new DesignBuilder('prob')
        .add('client', 'client')
        .add('service', 'svc', { replicas: 1, workers: 64, instanceType: 'medium' })
        .add('service', 'reads', { replicas: 1, workers: 64, instanceType: 'medium' })
        .add('service', 'writes', { replicas: 1, workers: 64, instanceType: 'medium' })
        .connect('client', 'svc')
        .connect('svc', 'reads', { appliesTo: 'read', callProbability: 0.3 })
        .connect('svc', 'writes', { appliesTo: 'write', callProbability: 0.6 })
        .build(),
      scenario: scenario({
        durationMs: 60_000,
        warmupMs: 0,
        traffic: { shape: { kind: 'constant', rps: 1000 }, readRatio: 0.75 },
      }),
    };
    const s = runToCompletion(input);
    const served = s.nodes[1]!.ok + s.nodes[1]!.failed;
    const reads = s.nodes[2]!.arrivals;
    const writes = s.nodes[3]!.arrivals;
    expect(Math.abs(reads / (served * 0.75 * 0.3) - 1)).toBeLessThan(0.02);
    expect(Math.abs(writes / (served * 0.25 * 0.6) - 1)).toBeLessThan(0.02);
  });
});
