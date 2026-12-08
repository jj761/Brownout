// Non-reactive store of every metric frame of the current run. Frames are
// appended as the worker posts them and kept for the whole run so the timeline can be
// scrubbed. Readers poll it from their own animation loops or on throttled ticks.
import {
  EI,
  G,
  GI,
  NF,
  NI,
  type EdgeField,
  type FrameGlobal,
  type FrameLayout,
  type NodeField,
} from '@brownout/shared';

export class FrameStore {
  private buf = new Float64Array(0);
  count = 0;
  layout: FrameLayout | null = null;

  reset(layout: FrameLayout | null): void {
    this.layout = layout;
    this.count = 0;
    if (layout !== null && this.buf.length === 0)
      this.buf = new Float64Array(layout.frameSize * 512);
  }

  append(chunk: Float64Array, count: number): void {
    const size = this.layout?.frameSize;
    if (size === undefined || count === 0) return;
    const need = (this.count + count) * size;
    if (need > this.buf.length) {
      const grown = new Float64Array(Math.max(need, this.buf.length * 2));
      grown.set(this.buf.subarray(0, this.count * size));
      this.buf = grown;
    }
    this.buf.set(chunk.subarray(0, count * size), this.count * size);
    this.count += count;
  }

  private base(frame: number): number {
    return frame * this.layout!.frameSize;
  }

  /** End time (ms) of frame `frame`. */
  tEnd(frame: number): number {
    return this.buf[this.base(frame)]!;
  }

  /** Length (ms) of frame `frame`. */
  span(frame: number): number {
    return this.tEnd(frame) - (frame > 0 ? this.tEnd(frame - 1) : 0);
  }

  global(frame: number, field: FrameGlobal): number {
    return this.buf[this.base(frame) + GI[field]]!;
  }

  node(frame: number, node: number, field: NodeField): number {
    return this.buf[this.base(frame) + G + node * NF + NI[field]]!;
  }

  edge(frame: number, edge: number, field: EdgeField): number {
    return this.buf[this.base(frame) + G + this.layout!.nodeCount * NF + edge * 3 + EI[field]]!;
  }

  /** Index of the last frame ending at or before `t`, or −1. */
  indexAt(t: number): number {
    let lo = 0;
    let hi = this.count - 1;
    let ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.tEnd(mid) <= t) {
        ans = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return ans;
  }
}
