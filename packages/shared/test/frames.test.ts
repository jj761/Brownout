import { describe, expect, it } from 'vitest';
import { EF, G, NF, frameLayout, frameSize, readEdge, readGlobal, readNode } from '../src/index';

describe('frame layout', () => {
  it('has the documented field counts', () => {
    expect(G).toBe(17);
    expect(NF).toBe(12);
    expect(EF).toBe(3);
    expect(frameSize(2, 3)).toBe(17 + 24 + 9);
  });

  it('reads fields at the right offsets', () => {
    const layout = frameLayout(2, 1);
    const buf = new Float64Array(layout.frameSize * 2);
    const f1 = layout.frameSize;
    buf[f1 + 3] = 7; // rootsFailed
    buf[f1 + G + NF * 1 + 5] = 0.5; // node 1 utilization
    buf[f1 + G + NF * 2 + 2] = 4; // edge 0 retries
    expect(readGlobal(buf, layout, 1, 'rootsFailed')).toBe(7);
    expect(readNode(buf, layout, 1, 1, 'utilization')).toBe(0.5);
    expect(readEdge(buf, layout, 1, 0, 'retries')).toBe(4);
  });
});
