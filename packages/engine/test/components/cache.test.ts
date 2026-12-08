// Cache: prewarm, LRU steady state, write invalidation, crash.
import { describe, expect, it } from 'vitest';
import { DesignBuilder, type ScheduledFault } from '@brownout/shared';
import { ZipfSampler } from '../../src/core/distributions';
import { runToCompletion, type SimInput } from '../../src/index';
import { fullRun, scenario, sum } from '../helpers';

const KEYS = 100_000;
const ZIPF = 0.99;
const CAPACITY = 10_000;

function cacheInput(opts: {
  seed?: string;
  prewarm?: boolean;
  readRatio?: number;
  durationMs?: number;
  keys?: number;
  zipf?: number;
  rps?: number;
  faults?: ScheduledFault[];
}): SimInput {
  return {
    seed: opts.seed ?? 'cache',
    design: new DesignBuilder('cache')
      .add('client', 'client')
      .add('cache', 'cache', { capacityKeys: CAPACITY, prewarm: opts.prewarm ?? true })
      .add('database', 'db', { instanceType: 'large', workers: 400, queueCapacity: 100_000 })
      .connect('client', 'cache')
      .connect('cache', 'db')
      .build(),
    scenario: scenario({
      durationMs: opts.durationMs ?? 30_000,
      warmupMs: 0,
      traffic: {
        shape: { kind: 'constant', rps: opts.rps ?? 4000 },
        readRatio: opts.readRatio ?? 1,
        keyspace: { size: opts.keys ?? KEYS, zipfExponent: opts.zipf ?? ZIPF },
      },
      faults: opts.faults ?? [],
    }),
  };
}

/**
 * Che's approximation of the LRU hit ratio under independent references: find the
 * characteristic time T with Σ (1 − e^(−p_i·T)) = C, then hit = Σ p_i (1 − e^(−p_i·T)).
 */
function cheHitRatio(n: number, s: number, capacity: number): number {
  const p = new Float64Array(n);
  let norm = 0;
  for (let k = 0; k < n; k++) norm += p[k] = 1 / Math.pow(k + 1, s);
  for (let k = 0; k < n; k++) p[k]! /= norm;
  const occupancy = (T: number) => {
    let o = 0;
    for (let k = 0; k < n; k++) o += 1 - Math.exp(-p[k]! * T);
    return o;
  };
  let lo = 0;
  let hi = 1;
  while (occupancy(hi) < capacity) hi *= 2;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (occupancy(mid) < capacity) lo = mid;
    else hi = mid;
  }
  let hit = 0;
  for (let k = 0; k < n; k++) hit += p[k]! * (1 - Math.exp(-p[k]! * lo));
  return hit;
}

describe('cache', () => {
  it('prewarmed hit ratio starts at the Zipf CDF at capacity (±2%, 5 seeds)', () => {
    const cdf = new ZipfSampler(KEYS, ZIPF).cdfAt(CAPACITY);
    let hits = 0;
    let lookups = 0;
    for (const seed of ['p1', 'p2', 'p3', 'p4', 'p5']) {
      const run = fullRun(cacheInput({ seed, durationMs: 1000 }));
      const ratio = run.node('cache', 'extraA');
      const reads = run.node('cache', 'arrivals');
      ratio.forEach((r, i) => {
        hits += r * reads[i]!;
        lookups += reads[i]!;
      });
    }
    expect(Math.abs(hits / lookups / cdf - 1)).toBeLessThan(0.02);
  });

  it('LRU steady-state hit ratio matches the Che approximation (±2%)', () => {
    const che = cheHitRatio(KEYS, ZIPF, CAPACITY);
    // Cold start, 60 s at 4,000 reads/s: the first 20 s are warmup.
    const input = cacheInput({ prewarm: false, durationMs: 60_000 });
    input.scenario.warmupMs = 20_000;
    const s = runToCompletion(input);
    expect(Math.abs(s.nodes[1]!.hitRatio! / che - 1)).toBeLessThan(0.02);
  });

  it('writes invalidate: hit ratio ≈ P(previous access to the key was a read)', () => {
    for (const readRatio of [0.5, 0.8]) {
      // Keyspace well under capacity, so only invalidation causes misses; uniform keys
      // re-accessed every ~1 s, so the few-ms window before a miss fills is negligible.
      const s = runToCompletion(
        cacheInput({ readRatio, keys: 1000, zipf: 0, rps: 1000, durationMs: 60_000 }),
      );
      const hit = s.nodes[1]!.hitRatio!;
      expect(Math.abs(hit / readRatio - 1), `readRatio ${readRatio}`).toBeLessThan(0.02);
    }
  });

  it('misses and writes reach the origin; hits do not', () => {
    const s = runToCompletion(cacheInput({ readRatio: 0.9, durationMs: 10_000 }));
    const cache = s.nodes[1]!;
    const db = s.nodes[2]!;
    const reads = Math.round(cache.arrivals * 0.9);
    const expected = cache.arrivals - reads * cache.hitRatio!;
    expect(Math.abs(db.arrivals / expected - 1)).toBeLessThan(0.02);
  });

  it('a crash clears the cache: the origin load spikes, then falls as it warms up', () => {
    const run = fullRun(
      cacheInput({
        faults: [
          { atMs: 10_000, durationMs: 500, fault: { kind: 'crash', nodeId: 'cache', replica: 0 } },
        ],
      }),
    );
    const db = run.node('db', 'arrivals');
    const hit = run.node('cache', 'extraA');
    const before = sum(db.slice(95, 100)); // 9.5–10 s
    const cold = sum(db.slice(105, 110)); // 10.5–11 s: restarted empty
    const later = sum(db.slice(150, 155)); // 15–15.5 s
    expect(cold).toBeGreaterThan(2 * before);
    expect(later).toBeLessThan(cold);
    expect(hit[105]!).toBeLessThan(hit[99]! - 0.2);
    expect(hit[150]!).toBeGreaterThan(hit[105]!);
  });
});
