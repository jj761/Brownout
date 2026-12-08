import {
  STATUSES,
  frameLayout,
  readGlobal,
  readNode,
  deepMerge,
  defaultScenario,
  type DeepPartial,
  type EncodedFrames,
  type FrameGlobal,
  type NodeField,
  type RunSummary,
  type Scenario,
  type SimLogEntry,
  type Status,
} from '@brownout/shared';
import { createSimulation, type SimInput } from '../src/index';
import { stationDesign, stationScenario, type StationSpec } from './theory/designs';

export function stationInput(
  spec: StationSpec,
  seed = 'seed',
  extra: Partial<SimInput> = {},
): SimInput {
  return { design: stationDesign(spec), scenario: stationScenario(spec), seed, ...extra };
}

/** Concatenates drained frame batches into one buffer. */
export function concatFrames(batches: EncodedFrames[]): Float64Array {
  const total = batches.reduce((n, b) => n + b.buffer.length, 0);
  const out = new Float64Array(total);
  let o = 0;
  for (const b of batches) {
    out.set(b.buffer, o);
    o += b.buffer.length;
  }
  return out;
}

/** Byte-level equality of two float arrays (NaN-safe, -0 vs 0 sensitive). */
export function bytesEqual(a: Float64Array, b: Float64Array): boolean {
  if (a.length !== b.length) return false;
  const x = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  const y = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

/** Default scenario with `patch` overlaid; a traffic shape in the patch replaces the default. */
export function scenario(patch: DeepPartial<Scenario>): Scenario {
  const s = deepMerge<Scenario>(defaultScenario(), patch);
  const shape = patch.traffic?.shape;
  if (shape !== undefined) s.traffic.shape = structuredClone(shape) as Scenario['traffic']['shape'];
  return s;
}

export interface RootRecord {
  sentAt: number;
  latency: number;
  status: Status;
}

/** Runs to completion and records every finished root exactly (test hook). */
export function collectRoots(input: SimInput): RootRecord[] {
  const roots: RootRecord[] = [];
  const sim = createSimulation(input, {
    onRootFinished: (sentAt, t, status) =>
      roots.push({ sentAt, latency: t - sentAt, status: STATUSES[status]! }),
  });
  sim.advanceTo(input.scenario.durationMs);
  return roots;
}

export interface FullRun {
  summary: RunSummary;
  log: SimLogEntry[];
  /** Every finished root, in completion order. */
  roots: RootRecord[];
  /** Frame end times. */
  t: number[];
  global(field: FrameGlobal): number[];
  /** Per-frame series of a node field (node by id). */
  node(id: string, field: NodeField): number[];
}

/** Runs to completion keeping frames, log and summary, with series accessors. */
export function fullRun(input: SimInput): FullRun {
  const roots: RootRecord[] = [];
  const sim = createSimulation(input, {
    onRootFinished: (sentAt, t, status) =>
      roots.push({ sentAt, latency: t - sentAt, status: STATUSES[status]! }),
  });
  sim.advanceTo(input.scenario.durationMs);
  const { buffer, count } = sim.drainFrames();
  const layout = frameLayout(input.design.nodes.length, input.design.edges.length);
  const series = (f: (i: number) => number) => Array.from({ length: count }, (_, i) => f(i));
  const index = (id: string) => {
    const i = input.design.nodes.findIndex((n) => n.id === id);
    if (i < 0) throw new Error(`no node ${id}`);
    return i;
  };
  return {
    summary: sim.summary(),
    log: sim.drainLog(),
    roots,
    t: series((i) => readGlobal(buffer, layout, i, 'tEnd')),
    global: (field) => series((i) => readGlobal(buffer, layout, i, field)),
    node: (id, field) => {
      const n = index(id);
      return series((i) => readNode(buffer, layout, i, n, field));
    },
  };
}

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
