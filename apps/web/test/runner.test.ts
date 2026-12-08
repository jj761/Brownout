import {
  getPreset,
  type Design,
  type MainToWorker,
  type Scenario,
  type WorkerToMain,
} from '@brownout/shared';
import { describe, expect, it } from 'vitest';
import { SimRunner, type RunnerHost } from '../src/sim/runner';

type Posted = { msg: WorkerToMain; transfer: Transferable[] | undefined };

/** A host with a manual wall clock; `run()` drives scheduled ticks. */
class FakeHost implements RunnerHost {
  clock = 0;
  posted: Posted[] = [];
  pending: number | null = null;
  runner!: SimRunner;

  post(msg: WorkerToMain, transfer?: Transferable[]): void {
    this.posted.push({ msg, transfer });
  }
  now(): number {
    return this.clock;
  }
  schedule(delayMs: number): void {
    this.pending = delayMs;
  }
  /** Runs scheduled ticks, advancing the clock `wallPerTick` ms each, until none is left. */
  run(wallPerTick: number, maxTicks = 100_000): number {
    let ticks = 0;
    while (this.pending !== null && ticks < maxTicks) {
      this.clock += Math.max(this.pending, wallPerTick);
      this.pending = null;
      this.runner.tick();
      ticks++;
    }
    return ticks;
  }
  of<T extends WorkerToMain['t']>(t: T): Extract<WorkerToMain, { t: T }>[] {
    return this.posted.filter((p) => p.msg.t === t).map((p) => p.msg) as Extract<
      WorkerToMain,
      { t: T }
    >[];
  }
}

function setup() {
  const host = new FakeHost();
  const runner = new SimRunner(host);
  host.runner = runner;
  const send = (m: MainToWorker) => runner.handle(m);
  return { host, runner, send };
}

/** The Hockey Stick, shortened to 10 s. */
function doc(): { design: Design; scenario: Scenario; seed: string } {
  const p = getPreset('hockey-stick')!;
  return {
    design: p.design,
    scenario: { ...p.scenario, durationMs: 10_000, warmupMs: 1000 },
    seed: 'runner',
  };
}

/** All posted frames, concatenated. */
function frames(host: FakeHost): Float64Array {
  const parts = host.of('frames').map((m) => m.buffer.subarray(0, m.count * m.frameSize));
  const out = new Float64Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

describe('SimRunner', () => {
  it('posts ready and a status after init', () => {
    const { host, send } = setup();
    send({ t: 'init', ...doc() });
    expect(host.of('ready')).toHaveLength(1);
    expect(host.of('status')[0]!.simTime).toBe(0);
  });

  it('reports an invalid design instead of running it', () => {
    const { host, send } = setup();
    const d = doc();
    send({ t: 'init', ...d, design: { ...d.design, edges: [] } });
    expect(host.of('error')).toHaveLength(1);
    expect(host.of('ready')).toHaveLength(0);
  });

  it('keeps sim time in step with wall time × speed', () => {
    const { host, send } = setup();
    send({ t: 'init', ...doc() });
    send({ t: 'play', speed: 2 });
    host.run(20, 100); // 100 ticks × 20 ms = 2 s of wall time
    send({ t: 'pause' });
    const last = host.of('status').at(-1)!;
    expect(last.simTime).toBeGreaterThan(3500);
    expect(last.simTime).toBeLessThanOrEqual(4000);
  });

  it('transfers frame buffers instead of copying them', () => {
    const { host, send } = setup();
    send({ t: 'init', ...doc() });
    send({ t: 'step', simMs: 2000 });
    const posted = host.posted.find((p) => p.msg.t === 'frames')!;
    expect(posted.transfer).toHaveLength(1);
    expect(posted.transfer![0]).toBe((posted.msg as { buffer: Float64Array }).buffer.buffer);
  });

  it('runs to the end at max speed and posts done once', () => {
    const { host, send } = setup();
    send({ t: 'init', ...doc() });
    send({ t: 'play', speed: 'max' });
    host.run(1);
    expect(host.of('done')).toHaveLength(1);
    expect(host.of('done')[0]!.summary.simTimeMs).toBe(10_000);
    send({ t: 'play', speed: 'max' });
    host.run(1);
    expect(host.of('done')).toHaveLength(1);
  });

  it('produces the same frames whatever the tick sizes', () => {
    const a = setup();
    a.send({ t: 'init', ...doc() });
    a.send({ t: 'play', speed: 'max' });
    a.host.run(1);

    const b = setup();
    b.send({ t: 'init', ...doc() });
    b.send({ t: 'play', speed: 7 });
    b.host.run(13, 200);
    b.send({ t: 'step', simMs: 1234 });
    b.send({ t: 'play', speed: 'max' });
    b.host.run(1);

    const fa = frames(a.host);
    const fb = frames(b.host);
    expect(fa.length).toBeGreaterThan(0);
    expect(Buffer.from(fb.buffer).equals(Buffer.from(fa.buffer))).toBe(true);
  });

  it('applies a live fault at the current sim time and logs it', () => {
    const { host, send } = setup();
    send({ t: 'init', ...doc() });
    send({ t: 'step', simMs: 3000 });
    send({
      t: 'inject',
      fault: { kind: 'crash', nodeId: doc().design.nodes[2]!.id, replica: 'all' },
    });
    const applied = host.of('faultApplied');
    expect(applied).toHaveLength(1);
    expect(applied[0]!.atMs).toBe(3000);
    send({ t: 'clearFault', faultId: applied[0]!.faultId });
    expect(host.of('faultCleared')[0]!.atMs).toBe(3000);
    expect(host.of('log').flatMap((m) => m.entries).length).toBeGreaterThan(0);
  });
});
