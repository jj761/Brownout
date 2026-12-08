// The typed-array LRU behind the cache component must match a plain Map LRU exactly.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CacheState, cachePrewarm } from '../../src/components/cache';

/** Reference: Map iteration order is insertion order, so the first key is least recent. */
class MapLru {
  readonly m = new Map<number, true>();
  constructor(readonly cap: number) {}
  touch(k: number): boolean {
    if (!this.m.delete(k)) return false;
    this.m.set(k, true);
    return true;
  }
  insert(k: number): void {
    if (this.touch(k)) return;
    if (this.m.size >= this.cap) this.m.delete(this.m.keys().next().value!);
    this.m.set(k, true);
  }
}

describe('cache LRU', () => {
  it('matches a Map-based LRU under random touch/insert/remove/clear', () => {
    const KEYS = 40;
    const op = fc.tuple(fc.integer({ min: 0, max: 9 }), fc.integer({ min: 0, max: KEYS - 1 }));
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 12 }), fc.array(op, { maxLength: 500 }), (cap, ops) => {
        const lru = new CacheState(cap, KEYS);
        const ref = new MapLru(cap);
        for (const [o, k] of ops) {
          if (o < 4) expect(lru.touch(k)).toBe(ref.touch(k));
          else if (o < 8) {
            lru.insert(k);
            ref.insert(k);
          } else if (o < 9) {
            lru.remove(k);
            ref.m.delete(k);
          } else if (k === 0) {
            lru.clear();
            ref.m.clear();
          }
          expect(lru.size).toBe(ref.m.size);
        }
        for (let k = 0; k < KEYS; k++) expect(lru.has(k)).toBe(ref.m.has(k));
        // Same eviction order: filling with fresh keys evicts in recency order.
        const order = [...ref.m.keys()];
        for (let i = 0; i < order.length; i++) {
          // Insert a key not in either, then check the oldest is gone from both.
          const fresh = [...Array(KEYS).keys()].find((x) => !ref.m.has(x));
          if (fresh === undefined || ref.m.size < cap) break;
          lru.insert(fresh);
          ref.insert(fresh);
          for (let k = 0; k < KEYS; k++) expect(lru.has(k)).toBe(ref.m.has(k));
        }
      }),
    );
  });

  it('prewarm holds keys 0..cap−1 with key 0 most recently used', () => {
    const lru = new CacheState(3, 10);
    cachePrewarm(lru);
    expect([0, 1, 2, 3].map((k) => lru.has(k))).toEqual([true, true, true, false]);
    lru.insert(5); // evicts the least recent: key 2
    expect([0, 1, 2, 5].map((k) => lru.has(k))).toEqual([true, true, false, true]);
  });

  it('capacity above the keyspace is capped', () => {
    const lru = new CacheState(1000, 10);
    cachePrewarm(lru);
    expect(lru.size).toBe(10);
  });
});
