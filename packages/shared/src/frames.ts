// Metric frame layout shared by the engine (writer) and the UI (reader).
//
// One frame = FRAME_GLOBALS, then NODE_FIELDS for each node (design order), then
// EDGE_FIELDS for each edge (design order). frameSize = G + 12·N + 3·E.

export const FRAME_GLOBALS = [
  'tEnd',
  'rootsSent',
  'rootsOk',
  'rootsFailed',
  'successRps',
  'p50',
  'p90',
  'p99',
  'pMax',
  'costPerHour',
  'inFlightRoots',
  'timeouts',
  'rejected',
  'unavailable',
  'errors',
  'circuitOpen',
  'rateLimited',
] as const;

export const NODE_FIELDS = [
  'arrivals',
  'ok',
  'failed',
  'rejected',
  'queueLen',
  'utilization',
  'inFlight',
  'replicasUp',
  'replicasTotal',
  'localP99',
  /** Type-specific: cache hitRatio, queue backlog, breaker state, limiter tokens, db primaryIndex, lb healthyCount. */
  'extraA',
  /** Type-specific: queue oldestAgeMs, breaker failureRate. */
  'extraB',
] as const;

export const EDGE_FIELDS = ['calls', 'failures', 'retries'] as const;

export type FrameGlobal = (typeof FRAME_GLOBALS)[number];
export type NodeField = (typeof NODE_FIELDS)[number];
export type EdgeField = (typeof EDGE_FIELDS)[number];

export const G = FRAME_GLOBALS.length;
export const NF = NODE_FIELDS.length;
export const EF = EDGE_FIELDS.length;

function indexMap<T extends string>(fields: readonly T[]): Record<T, number> {
  return Object.fromEntries(fields.map((f, i) => [f, i])) as Record<T, number>;
}

/** Field name → offset within its block. */
export const GI = indexMap(FRAME_GLOBALS);
export const NI = indexMap(NODE_FIELDS);
export const EI = indexMap(EDGE_FIELDS);

export function frameSize(nodeCount: number, edgeCount: number): number {
  return G + NF * nodeCount + EF * edgeCount;
}

export interface FrameLayout {
  nodeCount: number;
  edgeCount: number;
  frameSize: number;
}

export function frameLayout(nodeCount: number, edgeCount: number): FrameLayout {
  return { nodeCount, edgeCount, frameSize: frameSize(nodeCount, edgeCount) };
}

/** Frames as produced by `Simulation.drainFrames()`. */
export interface EncodedFrames {
  buffer: Float64Array;
  count: number;
  frameSize: number;
}

export function readGlobal(
  buf: Float64Array,
  layout: FrameLayout,
  frame: number,
  field: FrameGlobal,
): number {
  return buf[frame * layout.frameSize + GI[field]]!;
}

export function readNode(
  buf: Float64Array,
  layout: FrameLayout,
  frame: number,
  node: number,
  field: NodeField,
): number {
  return buf[frame * layout.frameSize + G + node * NF + NI[field]]!;
}

export function readEdge(
  buf: Float64Array,
  layout: FrameLayout,
  frame: number,
  edge: number,
  field: EdgeField,
): number {
  return buf[frame * layout.frameSize + G + layout.nodeCount * NF + edge * EF + EI[field]]!;
}
