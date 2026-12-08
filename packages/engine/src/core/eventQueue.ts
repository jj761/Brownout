/**
 * Future event list: a binary min-heap ordered by (time, seq), plus FIFO "lanes".
 *
 * Event records live in parallel typed arrays; the heap holds record indices, so sifting
 * moves one int per level. `seq` comes from one counter shared by heap and lane pushes,
 * so equal-time events pop in scheduling order whichever structure holds them.
 *
 * A lane holds events of one type whose pushes have nondecreasing time, such as the
 * timeouts of one edge (always now + a fixed timeout). Only a lane's head is in the heap,
 * as a record carrying the head's own (time, seq); popping it advances the record to the
 * next entry in place. The pop order is therefore exactly that of a single heap, while
 * the heap stays small: at 30k rps the pending timeouts alone number about a million.
 *
 * Events can be cancelled: ordinary ones through an indexed heap (every record knows
 * its position), lane entries by a dead flag that is skipped when the lane reaches it.
 * Removing an event leaves the relative order of all others unchanged, so cancelling one
 * that would have been ignored anyway cannot change a run. Dead lane heads are settled
 * before every peek and pop, so peekTime() is always the time of a live event.
 */

class Lane {
  time: Float64Array;
  seq: Float64Array;
  a: Int32Array;
  b: Float64Array;
  c: Float64Array;
  dead: Uint8Array;
  mask: number;
  /** Absolute index of the head entry; entry k lives at ring index k & mask. */
  head = 0;
  /** Entries from head on, dead ones included. */
  len = 0;

  constructor(
    readonly type: number,
    cap = 64,
  ) {
    this.time = new Float64Array(cap);
    this.seq = new Float64Array(cap);
    this.a = new Int32Array(cap);
    this.b = new Float64Array(cap);
    this.c = new Float64Array(cap);
    this.dead = new Uint8Array(cap);
    this.mask = cap - 1;
  }

  grow(): void {
    const cap = (this.mask + 1) * 2;
    const mask = cap - 1;
    const move = <T extends Float64Array | Int32Array | Uint8Array>(src: T, dst: T): T => {
      for (let k = this.head; k < this.head + this.len; k++) dst[k & mask] = src[k & this.mask]!;
      return dst;
    };
    this.time = move(this.time, new Float64Array(cap));
    this.seq = move(this.seq, new Float64Array(cap));
    this.a = move(this.a, new Int32Array(cap));
    this.b = move(this.b, new Float64Array(cap));
    this.c = move(this.c, new Float64Array(cap));
    this.dead = move(this.dead, new Uint8Array(cap));
    this.mask = mask;
  }

  /** Drops dead entries at the head. */
  skipDead(): void {
    while (this.len > 0 && this.dead[this.head & this.mask] === 1) {
      this.dead[this.head & this.mask] = 0;
      this.head++;
      this.len--;
    }
  }
}

export class EventQueue {
  private cap: number;
  private heapSize = 0;
  private pending = 0;
  private seqCounter = 0;

  private time: Float64Array;
  private seq: Float64Array;
  private type: Uint8Array;
  private pa: Int32Array;
  private pb: Float64Array;
  private pc: Float64Array;
  /** Lane index of a record, or −1 for an ordinary event. */
  private laneOf: Int32Array;
  /** Heap position of a record, or −1 once it has left the heap. */
  private where: Int32Array;
  private heap: Int32Array;
  private free: Int32Array;
  private freeTop = 0;
  private nextRecord = 0;
  private readonly lanes: Lane[] = [];

  // Scratch fields filled by pop().
  t = 0;
  ty = 0;
  ea = 0;
  eb = 0;
  ec = 0;

  constructor(initialCapacity = 1 << 12) {
    this.cap = initialCapacity;
    this.time = new Float64Array(initialCapacity);
    this.seq = new Float64Array(initialCapacity);
    this.type = new Uint8Array(initialCapacity);
    this.pa = new Int32Array(initialCapacity);
    this.pb = new Float64Array(initialCapacity);
    this.pc = new Float64Array(initialCapacity);
    this.laneOf = new Int32Array(initialCapacity);
    this.where = new Int32Array(initialCapacity);
    this.heap = new Int32Array(initialCapacity);
    this.free = new Int32Array(initialCapacity);
  }

  /** Pending events, in the heap and in every lane. */
  get size(): number {
    return this.pending;
  }

  /** Time of the earliest live event, or Infinity when empty. */
  peekTime(): number {
    this.settle();
    return this.heapSize === 0 ? Infinity : this.time[this.heap[0]!]!;
  }

  /** Until the root is a live event: advances lanes whose head was cancelled. */
  private settle(): void {
    while (this.heapSize > 0) {
      const r = this.heap[0]!;
      const lane = this.laneOf[r]!;
      if (lane < 0) return;
      const l = this.lanes[lane]!;
      if (l.dead[l.head & l.mask] === 0) return;
      l.skipDead();
      this.advanceLaneRecord(r, l);
    }
  }

  /** The root record `r` of lane `l` now stands for the lane's new head (or leaves). */
  private advanceLaneRecord(r: number, l: Lane): void {
    if (l.len > 0) {
      // The next entry sorts no earlier: re-key the record and sift it down.
      const n = l.head & l.mask;
      this.time[r] = l.time[n]!;
      this.seq[r] = l.seq[n]!;
      this.siftDown(0, r);
    } else {
      this.removeRoot(r);
    }
  }

  private removeRoot(r: number): void {
    this.where[r] = -1;
    this.free[this.freeTop++] = r;
    const last = this.heap[--this.heapSize]!;
    if (this.heapSize > 0) this.siftDown(0, last);
  }

  /** Creates a lane for events of `type`; returns its index for pushLane. */
  addLane(type: number): number {
    this.lanes.push(new Lane(type));
    return this.lanes.length - 1;
  }

  private record(t: number, s: number, type: number, lane: number): number {
    if (this.heapSize === this.cap) this.grow();
    const r = this.freeTop > 0 ? this.free[--this.freeTop]! : this.nextRecord++;
    this.time[r] = t;
    this.seq[r] = s;
    this.type[r] = type;
    this.laneOf[r] = lane;
    return r;
  }

  /** Schedules an ordinary event; returns its record, a handle for cancel(). */
  push(t: number, type: number, a: number, b: number, c: number): number {
    const r = this.record(t, this.seqCounter++, type, -1);
    this.pa[r] = a;
    this.pb[r] = b;
    this.pc[r] = c;
    this.pending++;
    this.siftUp(this.heapSize++, r);
    return r;
  }

  /**
   * Removes a pending ordinary event. `r` must come from push() and must not have been
   * popped or cancelled yet (its record may since have been reused).
   */
  cancel(r: number): void {
    const i = this.where[r]!;
    this.where[r] = -1;
    this.free[this.freeTop++] = r;
    this.pending--;
    const last = this.heap[--this.heapSize]!;
    if (i === this.heapSize) return; // it was the last leaf
    if (i > 0 && this.less(last, this.heap[(i - 1) >> 1]!)) this.siftUp(i, last);
    else this.siftDown(i, last);
  }

  /**
   * Appends to a lane. `t` must not be earlier than the lane's last push. Returns the
   * entry's absolute index in the lane, a handle for cancelLane().
   */
  pushLane(lane: number, t: number, a: number, b: number, c: number): number {
    const l = this.lanes[lane]!;
    if (l.len > l.mask) l.grow();
    const s = this.seqCounter++;
    const k = l.head + l.len;
    const i = k & l.mask;
    l.time[i] = t;
    l.seq[i] = s;
    l.a[i] = a;
    l.b[i] = b;
    l.c[i] = c;
    l.dead[i] = 0;
    l.len++;
    this.pending++;
    if (l.len === 1) {
      const r = this.record(t, s, l.type, lane); // may grow: before taking a heap position
      this.siftUp(this.heapSize++, r);
    }
    return k;
  }

  /** Cancels lane entry `k` (from pushLane), which must still be pending. */
  cancelLane(lane: number, k: number): void {
    const l = this.lanes[lane]!;
    l.dead[k & l.mask] = 1;
    this.pending--;
  }

  /** Removes the earliest live event into the scratch fields. Caller must check size > 0. */
  pop(): void {
    this.settle();
    const r = this.heap[0]!;
    this.pending--;
    this.t = this.time[r]!;
    this.ty = this.type[r]!;
    const lane = this.laneOf[r]!;
    if (lane >= 0) {
      const l = this.lanes[lane]!;
      const h = l.head & l.mask;
      this.ea = l.a[h]!;
      this.eb = l.b[h]!;
      this.ec = l.c[h]!;
      l.head++;
      l.len--;
      l.skipDead();
      this.advanceLaneRecord(r, l);
      return;
    }
    this.ea = this.pa[r]!;
    this.eb = this.pb[r]!;
    this.ec = this.pc[r]!;
    this.removeRoot(r);
  }

  private less(r1: number, r2: number): boolean {
    const t1 = this.time[r1]!;
    const t2 = this.time[r2]!;
    return t1 < t2 || (t1 === t2 && this.seq[r1]! < this.seq[r2]!);
  }

  private siftUp(pos: number, r: number): void {
    const heap = this.heap;
    while (pos > 0) {
      const parent = (pos - 1) >> 1;
      const pr = heap[parent]!;
      if (!this.less(r, pr)) break;
      heap[pos] = pr;
      this.where[pr] = pos;
      pos = parent;
    }
    heap[pos] = r;
    this.where[r] = pos;
  }

  private siftDown(pos: number, r: number): void {
    const heap = this.heap;
    const n = this.heapSize;
    const half = n >> 1;
    while (pos < half) {
      let child = 2 * pos + 1;
      let cr = heap[child]!;
      const right = child + 1;
      if (right < n) {
        const rr = heap[right]!;
        if (this.less(rr, cr)) {
          child = right;
          cr = rr;
        }
      }
      if (!this.less(cr, r)) break;
      heap[pos] = cr;
      this.where[cr] = pos;
      pos = child;
    }
    heap[pos] = r;
    this.where[r] = pos;
  }

  private grow(): void {
    const cap = this.cap * 2;
    const grow64 = (a: Float64Array) => {
      const b = new Float64Array(cap);
      b.set(a);
      return b;
    };
    const grow32 = (a: Int32Array) => {
      const b = new Int32Array(cap);
      b.set(a);
      return b;
    };
    this.time = grow64(this.time);
    this.seq = grow64(this.seq);
    const type = new Uint8Array(cap);
    type.set(this.type);
    this.type = type;
    this.pa = grow32(this.pa);
    this.pb = grow64(this.pb);
    this.pc = grow64(this.pc);
    this.laneOf = grow32(this.laneOf);
    this.where = grow32(this.where);
    this.heap = grow32(this.heap);
    this.free = grow32(this.free);
    this.cap = cap;
  }
}
