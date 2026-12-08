// Struct-of-arrays pool of call records. A call is one hop attempt,
// caller → callee over one edge. Records are recycled through a free list; every event
// that refers to a call stores (slot, generation), and `free` bumps the generation so
// stale events are ignored (lazy cancellation).
//
// Lifetime is reference counted. A record holds:
//   - one ref for the caller, released when the caller gets an outcome (response/timeout);
//   - one ref for the callee side, from issue until the callee finishes or rejects it;
//     a scheduled RESPONSE event inherits this ref until it is processed;
//   - one ref while a RETRY_SEND event references it.
// The record is freed when refs reach 0.

/** Call states. */
export const CS_TRANSIT = 0;
export const CS_QUEUED = 1;
export const CS_IN_SERVICE = 2;
export const CS_WAITING = 3;
export const CS_DONE = 4;
export const CS_ABORTED = 5;

export const KIND_READ = 0;
export const KIND_WRITE = 1;

type Grow = {
  [K in keyof CallPool]: CallPool[K] extends ArrayBufferView ? K : never;
}[keyof CallPool];

export class CallPool {
  private cap: number;
  private freeList: Int32Array;
  private freeTop = 0;
  private nextSlot = 0;
  /** Number of live records (allocated and not yet freed). */
  live = 0;

  gen: Uint32Array;
  refs: Uint8Array;
  state: Uint8Array;
  callerDone: Uint8Array;

  rootId: Int32Array;
  parentSlot: Int32Array;
  parentGen: Uint32Array;
  /** Index of this call among its parent's logical children (shared by retries). */
  childIdx: Int32Array;

  callerNode: Int32Array;
  calleeNode: Int32Array;
  /** Global replica id at the callee. */
  calleeReplica: Int32Array;
  edge: Int32Array;

  kind: Uint8Array;
  key: Int32Array;
  attempt: Uint8Array;

  sentAt: Float64Array;
  arrivedAt: Float64Array;
  deadline: Float64Array;
  /** First-attempt send time of the root request this call belongs to (amendment A11). */
  rootSentAt: Float64Array;
  /** Event-queue record of a cancellable caller-side timeout, or −1. */
  timer: Int32Array;

  pendingChildren: Int32Array;
  nextChild: Int32Array;
  aggStatus: Uint8Array;

  /** Intrusive list of calls resident on a replica (amendment A4). */
  resPrev: Int32Array;
  resNext: Int32Array;

  constructor(initialCapacity = 1 << 14) {
    const n = initialCapacity;
    this.cap = n;
    this.freeList = new Int32Array(n);
    this.gen = new Uint32Array(n);
    this.refs = new Uint8Array(n);
    this.state = new Uint8Array(n);
    this.callerDone = new Uint8Array(n);
    this.rootId = new Int32Array(n);
    this.parentSlot = new Int32Array(n);
    this.parentGen = new Uint32Array(n);
    this.childIdx = new Int32Array(n);
    this.callerNode = new Int32Array(n);
    this.calleeNode = new Int32Array(n);
    this.calleeReplica = new Int32Array(n);
    this.edge = new Int32Array(n);
    this.kind = new Uint8Array(n);
    this.key = new Int32Array(n);
    this.attempt = new Uint8Array(n);
    this.sentAt = new Float64Array(n);
    this.arrivedAt = new Float64Array(n);
    this.deadline = new Float64Array(n);
    this.rootSentAt = new Float64Array(n);
    this.timer = new Int32Array(n);
    this.pendingChildren = new Int32Array(n);
    this.nextChild = new Int32Array(n);
    this.aggStatus = new Uint8Array(n);
    this.resPrev = new Int32Array(n);
    this.resNext = new Int32Array(n);
  }

  /** Allocates a slot. Fields hold stale values: the caller must set every field it reads. */
  alloc(): number {
    if (this.freeTop === 0 && this.nextSlot === this.cap) this.grow();
    const slot = this.freeTop > 0 ? this.freeList[--this.freeTop]! : this.nextSlot++;
    this.live++;
    this.callerDone[slot] = 0;
    this.resPrev[slot] = -1;
    this.resNext[slot] = -1;
    return slot;
  }

  isLive(slot: number, gen: number): boolean {
    return this.gen[slot] === gen;
  }

  /** Drops one reference; frees the record when none remain. */
  release(slot: number): void {
    const r = this.refs[slot]! - 1;
    this.refs[slot] = r;
    if (r === 0) this.free(slot);
  }

  private free(slot: number): void {
    this.gen[slot] = (this.gen[slot]! + 1) >>> 0;
    this.freeList[this.freeTop++] = slot;
    this.live--;
  }

  private grow(): void {
    const cap = this.cap * 2;
    const fields: Grow[] = [
      'freeList' as Grow,
      'gen',
      'refs',
      'state',
      'callerDone',
      'rootId',
      'parentSlot',
      'parentGen',
      'childIdx',
      'callerNode',
      'calleeNode',
      'calleeReplica',
      'edge',
      'kind',
      'key',
      'attempt',
      'sentAt',
      'arrivedAt',
      'deadline',
      'rootSentAt',
      'timer',
      'pendingChildren',
      'nextChild',
      'aggStatus',
      'resPrev',
      'resNext',
    ];
    const self = this as unknown as Record<
      string,
      Uint8Array | Uint32Array | Int32Array | Float64Array
    >;
    for (const f of fields) {
      const old = self[f]!;
      const Ctor = old.constructor as new (n: number) => typeof old;
      const next = new Ctor(cap);
      next.set(old as never);
      self[f] = next;
    }
    this.cap = cap;
  }
}
