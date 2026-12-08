import { describe, expect, it } from 'vitest';
import { CallPool } from '../../src/core/callPool';
import { RingQueue } from '../../src/core/ringQueue';

describe('CallPool', () => {
  it('frees on last release and bumps the generation', () => {
    const p = new CallPool(2);
    const s = p.alloc();
    const g = p.gen[s]!;
    p.refs[s] = 2;
    p.release(s);
    expect(p.isLive(s, g)).toBe(true);
    p.release(s);
    expect(p.isLive(s, g)).toBe(false);
    expect(p.live).toBe(0);
    expect(p.alloc()).toBe(s); // reused
  });

  it('grows while preserving data', () => {
    const p = new CallPool(2);
    const slots = Array.from({ length: 100 }, (_, i) => {
      const s = p.alloc();
      p.sentAt[s] = i * 1.5;
      p.key[s] = i;
      return s;
    });
    expect(p.live).toBe(100);
    slots.forEach((s, i) => {
      expect(p.sentAt[s]).toBe(i * 1.5);
      expect(p.key[s]).toBe(i);
    });
  });
});

describe('RingQueue', () => {
  it('is FIFO across wrap-around and growth', () => {
    const q = new RingQueue(3);
    const out: number[] = [];
    let next = 0;
    for (let round = 0; round < 50; round++) {
      for (let i = 0; i < (round % 7) + 1; i++) q.push(next++);
      for (let i = 0; i < (round % 5) + 1 && q.length > 0; i++) out.push(q.shift());
    }
    while (q.length > 0) out.push(q.shift());
    expect(out).toEqual(Array.from({ length: next }, (_, i) => i));
  });
});
