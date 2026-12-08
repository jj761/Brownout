import { frameLayout, G, GI, NF, NI } from '@brownout/shared';
import { describe, expect, it } from 'vitest';
import { FrameStore } from '../src/sim/frameStore';

const layout = frameLayout(2, 1);

/** `count` frames 100 ms apart starting after `first`; p99 = frame index, node 1 util = index/100. */
function chunk(first: number, count: number): Float64Array {
  const buf = new Float64Array(count * layout.frameSize);
  for (let k = 0; k < count; k++) {
    const i = first + k;
    const o = k * layout.frameSize;
    buf[o] = (i + 1) * 100;
    buf[o + GI.p99] = i;
    buf[o + G + NF + NI.utilization] = i / 100;
  }
  return buf;
}

describe('FrameStore', () => {
  it('appends chunks across growth and reads fields back', () => {
    const f = new FrameStore();
    f.reset(layout);
    let n = 0;
    while (n < 2000) {
      const c = 1 + (n % 37);
      f.append(chunk(n, c), c);
      n += c;
    }
    expect(f.count).toBe(n);
    for (const i of [0, 1, 511, 512, 1500, n - 1]) {
      expect(f.tEnd(i)).toBe((i + 1) * 100);
      expect(f.global(i, 'p99')).toBe(i);
      expect(f.node(i, 1, 'utilization')).toBeCloseTo(i / 100);
      expect(f.span(i)).toBe(100);
    }
  });

  it('finds the last frame ending at or before a time', () => {
    const f = new FrameStore();
    f.reset(layout);
    f.append(chunk(0, 10), 10);
    expect(f.indexAt(50)).toBe(-1);
    expect(f.indexAt(100)).toBe(0);
    expect(f.indexAt(199.9)).toBe(0);
    expect(f.indexAt(1000)).toBe(9);
    expect(f.indexAt(1e9)).toBe(9);
  });

  it('reset empties the store and ignores appends without a layout', () => {
    const f = new FrameStore();
    f.append(chunk(0, 3), 3);
    expect(f.count).toBe(0);
    f.reset(layout);
    f.append(chunk(0, 3), 3);
    f.reset(layout);
    expect(f.count).toBe(0);
  });
});
