import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { EventQueue } from '../../src/core/eventQueue';

describe('EventQueue', () => {
  it('pops in (time, seq) order and grows', () => {
    const q = new EventQueue(4);
    const times = [5, 1, 3, 1, 9, 0, 3, 3, 7, 2];
    times.forEach((t, i) => q.push(t, 1, i, 0, 0));
    expect(q.size).toBe(10);
    const order: number[] = [];
    while (q.size > 0) {
      q.pop();
      order.push(q.ea);
    }
    expect(order).toEqual([5, 1, 3, 9, 2, 6, 7, 0, 8, 4]);
    expect(q.peekTime()).toBe(Infinity);
  });

  it('matches a stable sorted reference under random push/pop interleavings', () => {
    fc.assert(
      fc.property(
        fc.array(fc.oneof(fc.integer({ min: 0, max: 50 }), fc.constant(-1)), { maxLength: 400 }),
        (ops) => {
          const q = new EventQueue(2);
          const ref: { t: number; id: number }[] = [];
          let id = 0;
          for (const op of ops) {
            if (op >= 0) {
              q.push(op, 2, id, op * 2, -op);
              ref.push({ t: op, id: id++ });
            } else if (ref.length > 0) {
              ref.sort((a, b) => a.t - b.t || a.id - b.id);
              const want = ref.shift()!;
              q.pop();
              expect([q.t, q.ea, q.eb, q.ec, q.ty]).toEqual([
                want.t,
                want.id,
                want.t * 2,
                -want.t,
                2,
              ]);
            }
          }
          expect(q.size).toBe(ref.length);
        },
      ),
    );
  });

  it('lanes pop in exactly the order of a single heap', () => {
    // Ops: push to the heap, push to lane i (time = lane cursor + step), or pop.
    const op = fc.oneof(
      fc.record({ k: fc.constant('heap' as const), t: fc.integer({ min: 0, max: 60 }) }),
      fc.record({
        k: fc.constant('lane' as const),
        lane: fc.integer({ min: 0, max: 2 }),
        step: fc.integer({ min: 0, max: 5 }),
      }),
      fc.record({ k: fc.constant('pop' as const) }),
    );
    fc.assert(
      fc.property(fc.array(op, { maxLength: 400 }), (ops) => {
        const q = new EventQueue(2);
        const lanes = [q.addLane(7), q.addLane(8), q.addLane(9)];
        const cursor = [0, 0, 0];
        const ref: { t: number; id: number; ty: number }[] = [];
        let id = 0;
        for (const o of ops) {
          if (o.k === 'heap') {
            q.push(o.t, 2, id, 0, 0);
            ref.push({ t: o.t, id: id++, ty: 2 });
          } else if (o.k === 'lane') {
            cursor[o.lane] = cursor[o.lane]! + o.step;
            q.pushLane(lanes[o.lane]!, cursor[o.lane]!, id, id * 2, -id);
            ref.push({ t: cursor[o.lane]!, id: id++, ty: 7 + o.lane });
          } else if (ref.length > 0) {
            ref.sort((a, b) => a.t - b.t || a.id - b.id);
            const want = ref.shift()!;
            expect(q.peekTime()).toBe(want.t);
            q.pop();
            expect([q.t, q.ty, q.ea]).toEqual([want.t, want.ty, want.id]);
            if (want.ty !== 2) expect([q.eb, q.ec]).toEqual([want.id * 2, -want.id]);
          }
          expect(q.size).toBe(ref.length);
        }
      }),
    );
  });

  it('cancelling heap events and lane entries removes exactly those events', () => {
    const op = fc.oneof(
      fc.record({ k: fc.constant('heap' as const), t: fc.integer({ min: 0, max: 60 }) }),
      fc.record({
        k: fc.constant('lane' as const),
        lane: fc.integer({ min: 0, max: 1 }),
        step: fc.integer({ min: 0, max: 4 }),
      }),
      fc.record({ k: fc.constant('cancel' as const), pick: fc.nat() }),
      fc.record({ k: fc.constant('pop' as const) }),
    );
    fc.assert(
      fc.property(fc.array(op, { maxLength: 500 }), (ops) => {
        const q = new EventQueue(2);
        const lanes = [q.addLane(7), q.addLane(8)];
        const cursor = [0, 0];
        type Ref = { t: number; id: number; ty: number; cancel: () => void };
        const ref: Ref[] = [];
        let id = 0;
        let floor = 0; // pops never go back in time: heap pushes stay ≥ the last pop
        for (const o of ops) {
          if (o.k === 'heap') {
            const t = floor + o.t;
            const r = q.push(t, 2, id, 0, 0);
            ref.push({ t, id: id++, ty: 2, cancel: () => q.cancel(r) });
          } else if (o.k === 'lane') {
            cursor[o.lane] = Math.max(cursor[o.lane]!, floor) + o.step;
            const lane = lanes[o.lane]!;
            const h = q.pushLane(lane, cursor[o.lane]!, id, 0, 0);
            ref.push({
              t: cursor[o.lane]!,
              id: id++,
              ty: 7 + o.lane,
              cancel: () => q.cancelLane(lane, h),
            });
          } else if (o.k === 'cancel' && ref.length > 0) {
            const [gone] = ref.splice(o.pick % ref.length, 1);
            gone!.cancel();
          } else if (o.k === 'pop' && ref.length > 0) {
            ref.sort((a, b) => a.t - b.t || a.id - b.id);
            const want = ref.shift()!;
            expect(q.peekTime()).toBe(want.t);
            q.pop();
            expect([q.t, q.ty, q.ea]).toEqual([want.t, want.ty, want.id]);
            floor = want.t;
          }
          expect(q.size).toBe(ref.length);
        }
        while (ref.length > 0) {
          ref.sort((a, b) => a.t - b.t || a.id - b.id);
          q.pop();
          expect(q.ea).toBe(ref.shift()!.id);
        }
        expect(q.peekTime()).toBe(Infinity);
      }),
    );
  });

  it('a lane grows past its initial ring size', () => {
    const q = new EventQueue();
    const lane = q.addLane(3);
    for (let i = 0; i < 1000; i++) q.pushLane(lane, i, i, 0, 0);
    q.push(499.5, 1, -1, 0, 0);
    const seen: number[] = [];
    while (q.size > 0) {
      q.pop();
      seen.push(q.ea);
    }
    expect(seen.length).toBe(1001);
    expect(seen.indexOf(-1)).toBe(500);
    expect(seen.filter((v) => v >= 0)).toEqual([...Array(1000).keys()]);
  });
});
