// Read-through LRU cache. Single instance in zone 0 (amendment A6).
import { CS_WAITING, KIND_READ } from '../core/callPool';
import { ST_OK } from '../core/constants';
import { sendChild } from '../model/calls';
import { finishCall } from '../model/station';
import type { NodeRt, SimState } from '../model/state';

/**
 * Fixed-capacity LRU over integer keys in [0, keyspace). Keys index `slotOf` directly
 * (keyspace ≤ 1M, so ≤ 4 MB); entries form a doubly-linked list in typed arrays, head =
 * least recently used. Every operation is O(1) and allocation-free.
 */
export class CacheState {
  readonly cap: number;
  /** key → slot + 1 (0 = absent). */
  private readonly slotOf: Int32Array;
  private readonly keyAt: Int32Array;
  private readonly prev: Int32Array;
  private readonly next: Int32Array;
  private head = -1;
  private tail = -1;
  size = 0;
  fLookups = 0;
  fHits = 0;
  pLookups = 0;
  pHits = 0;

  constructor(capacity: number, keyspace: number) {
    this.cap = Math.min(capacity, keyspace);
    this.slotOf = new Int32Array(keyspace);
    this.keyAt = new Int32Array(this.cap);
    this.prev = new Int32Array(this.cap);
    this.next = new Int32Array(this.cap);
  }

  has(key: number): boolean {
    return this.slotOf[key] !== 0;
  }

  private unlink(s: number): void {
    const p = this.prev[s]!;
    const n = this.next[s]!;
    if (p === -1) this.head = n;
    else this.next[p] = n;
    if (n === -1) this.tail = p;
    else this.prev[n] = p;
  }

  private linkTail(s: number): void {
    this.prev[s] = this.tail;
    this.next[s] = -1;
    if (this.tail === -1) this.head = s;
    else this.next[this.tail] = s;
    this.tail = s;
  }

  /** Hit test that also refreshes recency. */
  touch(key: number): boolean {
    const s = this.slotOf[key]! - 1;
    if (s < 0) return false;
    if (s !== this.tail) {
      this.unlink(s);
      this.linkTail(s);
    }
    return true;
  }

  /** Inserts as most recently used, evicting the least recently used when full. */
  insert(key: number): void {
    if (this.touch(key)) return;
    let s: number;
    if (this.size < this.cap) {
      s = this.size++;
    } else {
      s = this.head;
      this.unlink(s);
      this.slotOf[this.keyAt[s]!] = 0;
    }
    this.keyAt[s] = key;
    this.slotOf[key] = s + 1;
    this.linkTail(s);
  }

  /** Removes `key`; the freed slot is filled by moving the highest slot into it. */
  remove(key: number): void {
    const s = this.slotOf[key]! - 1;
    if (s < 0) return;
    this.unlink(s);
    this.slotOf[key] = 0;
    const last = --this.size;
    if (s !== last) {
      // Move entry `last` into slot `s`, keeping its list position.
      const k = this.keyAt[last]!;
      const p = this.prev[last]!;
      const n = this.next[last]!;
      this.keyAt[s] = k;
      this.prev[s] = p;
      this.next[s] = n;
      this.slotOf[k] = s + 1;
      if (p === -1) this.head = s;
      else this.next[p] = s;
      if (n === -1) this.tail = s;
      else this.prev[n] = s;
    }
  }

  clear(): void {
    this.slotOf.fill(0);
    this.head = this.tail = -1;
    this.size = 0;
  }
}

/** Inserts the hottest keys (Zipf rank 0 = hottest), hottest last so it is evicted last. */
export function cachePrewarm(cache: CacheState): void {
  for (let k = cache.cap - 1; k >= 0; k--) cache.insert(k);
}

/** SERVICE_DONE at the cache: hit, miss (call the origin) or write (invalidate + forward). */
export function cacheStep(sim: SimState, slot: number, node: NodeRt): void {
  const c = sim.calls;
  const cache = node.cache!;
  const key = c.key[slot]!;
  if (c.kind[slot] === KIND_READ) {
    const post = sim.now >= sim.warmup;
    cache.fLookups++;
    if (post) cache.pLookups++;
    if (cache.touch(key)) {
      cache.fHits++;
      if (post) cache.pHits++;
      finishCall(sim, slot, ST_OK);
      return;
    }
  } else {
    cache.remove(key);
  }
  c.state[slot] = CS_WAITING;
  sendChild(sim, slot, node.outEdges[0]!, 0);
}

/** The origin answered: on a successful read, fill the cache. */
export function cacheChildDone(sim: SimState, parent: number, status: number, node: NodeRt): void {
  const c = sim.calls;
  if (status === ST_OK && c.kind[parent] === KIND_READ) node.cache!.insert(c.key[parent]!);
  finishCall(sim, parent, status);
}
