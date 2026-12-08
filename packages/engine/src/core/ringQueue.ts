/** FIFO ring buffer of int32 values (call slots), growing by doubling. */
export class RingQueue {
  private buf: Int32Array;
  private head = 0;
  private len = 0;

  /** Capacity is rounded up to a power of two (the index mask needs it). */
  constructor(initialCapacity = 16) {
    let cap = 1;
    while (cap < initialCapacity) cap <<= 1;
    this.buf = new Int32Array(cap);
  }

  get length(): number {
    return this.len;
  }

  push(v: number): void {
    if (this.len === this.buf.length) this.grow();
    this.buf[(this.head + this.len) & (this.buf.length - 1)] = v;
    this.len++;
  }

  /** Caller must check length > 0. */
  shift(): number {
    const v = this.buf[this.head]!;
    this.head = (this.head + 1) & (this.buf.length - 1);
    this.len--;
    return v;
  }

  peek(): number {
    return this.buf[this.head]!;
  }

  clear(): void {
    this.head = 0;
    this.len = 0;
  }

  /** Calls fn for each element, oldest first. */
  forEach(fn: (v: number) => void): void {
    const mask = this.buf.length - 1;
    for (let i = 0; i < this.len; i++) fn(this.buf[(this.head + i) & mask]!);
  }

  private grow(): void {
    const old = this.buf;
    const next = new Int32Array(old.length * 2);
    const mask = old.length - 1;
    for (let i = 0; i < this.len; i++) next[i] = old[(this.head + i) & mask]!;
    this.buf = next;
    this.head = 0;
  }
}
