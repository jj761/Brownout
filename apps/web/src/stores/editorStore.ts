// The design being edited: nodes, edges, scenario, selection and undo/redo.
// The store holds the shared `Design` itself; React Flow nodes are derived from it, so
// converting to and from the saved format is the identity.
import {
  applyPhysics,
  CHALLENGE_CLIENT_ID,
  CLIENT_EDGE_TIMEOUT_MS,
  defaultEdgeConfig,
  makeNode,
  newId,
  type ChallengeRules,
  type Design,
  type DesignNode,
  type Edge,
  type EdgeConfig,
  type NodeType,
  type Scenario,
} from '@brownout/shared';
import { create } from 'zustand';
import { NODE_META } from '../editor/nodeMeta';

export type Selection = { kind: 'node' | 'edge'; id: string } | null;

export interface EditorDoc {
  design: Design;
  scenario: Scenario;
}

export const HISTORY_LIMIT = 100;
/** Consecutive edits to the same field within this window form one undo step. */
const COALESCE_MS = 1000;

export interface EditorState extends EditorDoc {
  seed: string;
  selection: Selection;
  past: EditorDoc[];
  future: EditorDoc[];
  dirty: boolean;
  /** Bumped by every change that affects simulation results (not positions or names). */
  simRevision: number;
  /** Bumped by every change at all (drives autosave). */
  revision: number;
  /** Bumped when a whole document is loaded: the canvas fits the new design into view. */
  loads: number;
  readOnly: boolean;
  /** Set while solving a challenge: its physics apply to new parts, its client is locked. */
  challenge: ChallengeRules | null;
  dragging: boolean;
  lastKey: string | null;
  lastKeyAt: number;
}

export function emptyDesign(title = 'Untitled design'): Design {
  return { schemaVersion: 1, meta: { title }, nodes: [], edges: [] };
}

/** `base`, or `base-2`, `base-3`, … whichever is free. */
export function uniqueName(design: Design, type: NodeType): string {
  const base = NODE_META[type].base;
  const taken = new Set(design.nodes.map((n) => n.name));
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

/** Why `source → target` cannot be connected, or null if it can. */
export function connectionError(design: Design, source: string, target: string): string | null {
  if (source === target) return 'A node cannot call itself.';
  const t = design.nodes.find((n) => n.id === target);
  const s = design.nodes.find((n) => n.id === source);
  if (s === undefined || t === undefined) return 'Unknown node.';
  if (t.type === 'client') return 'Nothing can call the client.';
  if (design.edges.some((e) => e.source === source && e.target === target)) {
    return 'These nodes are already connected.';
  }
  return null;
}

type SetFn = (fn: (s: EditorState) => Partial<EditorState>) => void;

/** Applies a document change as one undo step (or merges it into the last one). */
function commit(
  s: EditorState,
  next: Partial<EditorDoc>,
  opts: { key?: string; sim?: boolean } = {},
): Partial<EditorState> {
  const now = Date.now();
  const merge = opts.key !== undefined && opts.key === s.lastKey && now - s.lastKeyAt < COALESCE_MS;
  const past = merge
    ? s.past
    : [...s.past, { design: s.design, scenario: s.scenario }].slice(-HISTORY_LIMIT);
  return {
    ...next,
    past,
    future: [],
    dirty: true,
    revision: s.revision + 1,
    simRevision: opts.sim === false ? s.simRevision : s.simRevision + 1,
    lastKey: opts.key ?? null,
    lastKeyAt: now,
  };
}

/** Removes nodes/edges and everything that refers to them (edges, scheduled faults). */
function removeItems(doc: EditorDoc, nodeIds: Set<string>, edgeIds: Set<string>): EditorDoc {
  const edges = doc.design.edges.filter(
    (e) => !edgeIds.has(e.id) && !nodeIds.has(e.source) && !nodeIds.has(e.target),
  );
  const keptEdges = new Set(edges.map((e) => e.id));
  const faults = doc.scenario.faults.filter((f) => {
    const fault = f.fault;
    if ('nodeId' in fault) return !nodeIds.has(fault.nodeId);
    if (fault.kind === 'partition') return keptEdges.has(fault.edgeId);
    return true;
  });
  return {
    design: { ...doc.design, nodes: doc.design.nodes.filter((n) => !nodeIds.has(n.id)), edges },
    scenario: { ...doc.scenario, faults },
  };
}

function removeImpl(set: SetFn, nodeIds: string[], edgeIds: string[]): void {
  set((s) => {
    // A challenge's client node cannot be deleted.
    if (s.challenge !== null) nodeIds = nodeIds.filter((id) => id !== CHALLENGE_CLIENT_ID);
    if (nodeIds.length === 0 && edgeIds.length === 0) return {};
    const doc = removeItems(s, new Set(nodeIds), new Set(edgeIds));
    const sel = s.selection;
    const gone =
      sel !== null &&
      (sel.kind === 'node'
        ? !doc.design.nodes.some((n) => n.id === sel.id)
        : !doc.design.edges.some((e) => e.id === sel.id));
    return { ...commit(s, doc), selection: gone ? null : sel };
  });
}

function actions(set: SetFn, get: () => EditorState) {
  return {
    /** Replaces the whole document (clears history). */
    load(
      doc: EditorDoc,
      opts: { seed?: string; readOnly?: boolean; challenge?: ChallengeRules } = {},
    ): void {
      set((s) => ({
        design: doc.design,
        scenario: doc.scenario,
        seed: opts.seed ?? s.seed,
        readOnly: opts.readOnly ?? false,
        challenge: opts.challenge ?? null,
        selection: null,
        past: [],
        future: [],
        dirty: false,
        dragging: false,
        lastKey: null,
        revision: s.revision + 1,
        simRevision: s.simRevision + 1,
        loads: s.loads + 1,
      }));
    },

    setTitle(title: string): void {
      set((s) =>
        commit(s, { design: { ...s.design, meta: { title } } }, { key: 'title', sim: false }),
      );
    },

    addNode(type: NodeType, position: { x: number; y: number }): string {
      const d = get().design;
      const id = type === 'client' && !d.nodes.some((n) => n.id === 'client') ? 'client' : newId();
      let node = makeNode(type, id, uniqueName(d, type), position);
      const rules = get().challenge;
      if (rules !== null) {
        node = applyPhysics({ ...d, nodes: [node], edges: [] }, rules.physics).nodes[0]!;
      }
      set((s) => ({
        ...commit(s, { design: { ...s.design, nodes: [...s.design.nodes, node] } }),
        selection: { kind: 'node', id },
      }));
      return id;
    },

    /** Replaces a node (config edits). `key` merges rapid edits of one field. */
    updateNode(node: DesignNode, key?: string): void {
      set((s) => {
        const prev = s.design.nodes.find((n) => n.id === node.id);
        // Renames and moves do not change results; config edits do.
        const sim = prev === undefined || prev.config !== node.config;
        return commit(
          s,
          {
            design: {
              ...s.design,
              nodes: s.design.nodes.map((n) => (n.id === node.id ? node : n)),
            },
          },
          key === undefined ? { sim } : { key, sim },
        );
      });
    },

    /** Drag updates. The first move of a drag is one undo step; later moves join it. */
    moveNodes(moves: { id: string; x: number; y: number }[], dragging: boolean): void {
      set((s) => {
        const at = new Map(moves.map((m) => [m.id, m]));
        const nodes = s.design.nodes.map((n) => {
          const m = at.get(n.id);
          return m === undefined ? n : { ...n, position: { x: m.x, y: m.y } };
        });
        const startsDrag = !s.dragging;
        const past = startsDrag
          ? [...s.past, { design: s.design, scenario: s.scenario }].slice(-HISTORY_LIMIT)
          : s.past;
        return {
          design: { ...s.design, nodes },
          past,
          future: startsDrag ? [] : s.future,
          dragging,
          dirty: true,
          revision: s.revision + 1,
          lastKey: null,
        };
      });
    },

    connect(source: string, target: string): string | null {
      const s = get();
      if (connectionError(s.design, source, target) !== null) return null;
      let config = defaultEdgeConfig();
      const fromClient = s.design.nodes.find((n) => n.id === source)?.type === 'client';
      if (fromClient) config.timeoutMs = CLIENT_EDGE_TIMEOUT_MS;
      if (s.challenge !== null) {
        config = fromClient
          ? structuredClone(s.challenge.clientEdge)
          : { ...config, latencyMs: s.challenge.physics.edgeLatencyMs, callProbability: 1 };
      }
      const edge: Edge = { id: newId(), source, target, config };
      set((st) => commit(st, { design: { ...st.design, edges: [...st.design.edges, edge] } }));
      return edge.id;
    },

    updateEdge(id: string, config: EdgeConfig, key?: string): void {
      set((s) =>
        commit(
          s,
          {
            design: {
              ...s.design,
              edges: s.design.edges.map((e) => (e.id === id ? { ...e, config } : e)),
            },
          },
          key === undefined ? {} : { key },
        ),
      );
    },

    remove(nodeIds: string[], edgeIds: string[]): void {
      removeImpl(set, nodeIds, edgeIds);
    },

    removeSelection(): void {
      const sel = get().selection;
      if (sel === null) return;
      if (sel.kind === 'node') removeImpl(set, [sel.id], []);
      else removeImpl(set, [], [sel.id]);
    },

    setScenario(scenario: Scenario, key?: string): void {
      set((s) => commit(s, { scenario }, key === undefined ? {} : { key }));
    },

    setSeed(seed: string): void {
      set((s) => ({ seed, simRevision: s.simRevision + 1, revision: s.revision + 1 }));
    },

    select(selection: Selection): void {
      if (get().selection?.id === selection?.id && get().selection?.kind === selection?.kind)
        return;
      set(() => ({ selection }));
    },

    undo(): void {
      set((s) => {
        const prev = s.past[s.past.length - 1];
        if (prev === undefined) return {};
        return {
          ...prev,
          past: s.past.slice(0, -1),
          future: [{ design: s.design, scenario: s.scenario }, ...s.future],
          dirty: true,
          revision: s.revision + 1,
          simRevision: s.simRevision + 1,
          lastKey: null,
          selection: stillExists(prev.design, s.selection),
        };
      });
    },

    redo(): void {
      set((s) => {
        const next = s.future[0];
        if (next === undefined) return {};
        return {
          ...next,
          past: [...s.past, { design: s.design, scenario: s.scenario }],
          future: s.future.slice(1),
          dirty: true,
          revision: s.revision + 1,
          simRevision: s.simRevision + 1,
          lastKey: null,
          selection: stillExists(next.design, s.selection),
        };
      });
    },

    markSaved(): void {
      set(() => ({ dirty: false }));
    },
  };
}

function stillExists(design: Design, sel: Selection): Selection {
  if (sel === null) return null;
  const list: { id: string }[] = sel.kind === 'node' ? design.nodes : design.edges;
  return list.some((x) => x.id === sel.id) ? sel : null;
}

export type EditorActions = ReturnType<typeof actions>;

export const useEditorStore = create<EditorState & EditorActions>()((set, get) => ({
  design: emptyDesign(),
  scenario: {
    durationMs: 60_000,
    warmupMs: 5000,
    traffic: {
      shape: { kind: 'constant', rps: 100 },
      readRatio: 0.9,
      keyspace: { size: 100_000, zipfExponent: 0.99 },
    },
    faults: [],
  },
  seed: 'demo',
  selection: null,
  past: [],
  future: [],
  dirty: false,
  simRevision: 0,
  revision: 0,
  loads: 0,
  readOnly: false,
  challenge: null,
  dragging: false,
  lastKey: null,
  lastKeyAt: 0,
  ...actions(set, get),
}));

/** Non-hook access for event handlers and tests. */
export const editor = (): EditorState & EditorActions => useEditorStore.getState();
