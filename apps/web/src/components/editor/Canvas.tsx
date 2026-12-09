// The design canvas. React Flow nodes and edges are derived from the
// editor store on every change; the store stays the single source of truth.
import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  useReactFlow,
  type Connection,
  type Edge,
  type OnEdgesChange,
  type OnNodesChange,
} from '@xyflow/react';
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { NODE_TYPES, type NodeType } from '@brownout/shared';
import { connectionError, editor, useEditorStore } from '../../stores/editorStore';
import { openChaosMenu } from './chaosMenuStore';
import { Overlay } from './Overlay';
import { SimEdge, type SimEdgeType } from './SimEdge';
import { SimNode, type SimNodeType } from './SimNode';

export const DRAG_MIME = 'application/x-brownout-node';
/** Half the node card size: new nodes are centred on the drop point. */
const HALF = { x: 104, y: 40 };

const nodeTypes = { sim: SimNode };
const edgeTypes = { sim: SimEdge };

// React Flow 13 reads a numeric padding as pixels; a percentage scales with the pane.

/** Grid dots and arrowheads, from the theme's ink so both themes stay in step. */
const GRID = 'color-mix(in oklab, var(--ink) 16%, transparent)';
const ARROW = 'color-mix(in oklab, var(--ink) 55%, transparent)';

/**
 * `demo`: a non-interactive showcase (landing page). Nothing is selectable or editable,
 * the page scrolls over it, and the view refits when the container resizes.
 */
export function Canvas({ demo = false }: { demo?: boolean } = {}) {
  const rf = useReactFlow();
  const box = useRef<HTMLDivElement>(null);
  const nodes = useEditorStore((s) => s.design.nodes);
  const edges = useEditorStore((s) => s.design.edges);
  const selection = useEditorStore((s) => s.selection);
  const readOnly = useEditorStore((s) => s.readOnly);
  const loads = useEditorStore((s) => s.loads);
  const [measured, setMeasured] = useState<Record<string, { width: number; height: number }>>({});

  const rfNodes = useMemo<SimNodeType[]>(
    () =>
      nodes.map((n) => {
        const node: SimNodeType = {
          id: n.id,
          type: 'sim',
          position: n.position,
          data: demo ? { nodeId: n.id, demo } : { nodeId: n.id },
          selected: selection?.kind === 'node' && selection.id === n.id,
        };
        const m = measured[n.id];
        if (m) node.measured = m;
        return node;
      }),
    [nodes, selection, measured, demo],
  );

  const rfEdges = useMemo<SimEdgeType[]>(
    () =>
      edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        type: 'sim',
        data: { edgeId: e.id },
        selected: selection?.kind === 'edge' && selection.id === e.id,
        markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: ARROW },
      })),
    [edges, selection],
  );

  const onNodesChange: OnNodesChange<SimNodeType> = (changes) => {
    const moves: { id: string; x: number; y: number }[] = [];
    let dragging = false;
    let dims: Record<string, { width: number; height: number }> | null = null;
    for (const c of changes) {
      if (c.type === 'position' && c.position) {
        moves.push({ id: c.id, x: c.position.x, y: c.position.y });
        dragging ||= c.dragging === true;
      } else if (c.type === 'dimensions' && c.dimensions) {
        dims ??= {};
        dims[c.id] = c.dimensions;
      } else if (c.type === 'select' && c.selected) {
        editor().select({ kind: 'node', id: c.id });
      }
    }
    if (dims) setMeasured((m) => ({ ...m, ...dims }));
    if (moves.length > 0 && !readOnly) editor().moveNodes(moves, dragging);
  };

  const onEdgesChange: OnEdgesChange<SimEdgeType> = (changes) => {
    for (const c of changes) {
      if (c.type === 'select' && c.selected) editor().select({ kind: 'edge', id: c.id });
    }
  };

  const isValidConnection = (c: Edge | Connection) =>
    connectionError(editor().design, c.source, c.target) === null;

  const onDrop = (e: DragEvent) => {
    const type = e.dataTransfer.getData(DRAG_MIME) as NodeType;
    if (!NODE_TYPES.includes(type) || readOnly) return;
    e.preventDefault();
    const p = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    editor().addNode(type, { x: p.x - HALF.x, y: p.y - HALF.y });
  };

  // Demo: fit to bounds computed from the design and the measured cards. React Flow's own
  // fit can run before the cards are measured and leave the last one cut off.
  const allMeasured = nodes.length > 0 && nodes.every((n) => measured[n.id] !== undefined);
  useEffect(() => {
    const el = box.current;
    if (!demo || !allMeasured || el === null) return;
    const fit = () => {
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const n of nodes) {
        const m = measured[n.id]!;
        x0 = Math.min(x0, n.position.x);
        y0 = Math.min(y0, n.position.y);
        x1 = Math.max(x1, n.position.x + m.width);
        y1 = Math.max(y1, n.position.y + m.height);
      }
      void rf.fitBounds({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, { padding: '6%' });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [demo, allMeasured, nodes, measured, rf]);

  // Editor: fit each newly loaded design (a demo, a saved design) once its cards are measured.
  // The `fitView` prop only covers the first mount.
  const fittedLoad = useRef(-1);
  useEffect(() => {
    if (demo || !allMeasured || fittedLoad.current === loads) return;
    fittedLoad.current = loads;
    void rf.fitView({ padding: '10%' });
  }, [demo, allMeasured, loads, rf]);

  if (demo) {
    return (
      <div ref={box} className="absolute inset-0">
        <ReactFlow<SimNodeType, SimEdgeType>
          nodes={rfNodes}
          edges={rfEdges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={onNodesChange}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          panOnDrag={false}
          zoomOnScroll={false}
          zoomOnPinch={false}
          zoomOnDoubleClick={false}
          preventScrolling={false}
          deleteKeyCode={null}
          minZoom={0.1}
          maxZoom={1.2}
          fitView
          fitViewOptions={{ padding: '6%' }}
        >
          <Background gap={24} size={1} color={GRID} />
        </ReactFlow>
        <Overlay />
      </div>
    );
  }

  return (
    <div
      className="absolute inset-0"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(DRAG_MIME)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={onDrop}
    >
      <ReactFlow<SimNodeType, SimEdgeType>
        nodes={rfNodes}
        edges={rfEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={(c) => {
          editor().connect(c.source, c.target);
        }}
        isValidConnection={isValidConnection}
        onPaneClick={() => editor().select(null)}
        onNodeDragStop={() => editor().moveNodes([], false)}
        onNodeContextMenu={(e, n) => {
          e.preventDefault();
          editor().select({ kind: 'node', id: n.id });
          openChaosMenu({ kind: 'node', id: n.id }, e.clientX, e.clientY);
        }}
        onEdgeContextMenu={(e, edge) => {
          e.preventDefault();
          openChaosMenu({ kind: 'edge', id: edge.id }, e.clientX, e.clientY);
        }}
        deleteKeyCode={null}
        multiSelectionKeyCode={null}
        selectionKeyCode={null}
        nodesDraggable={!readOnly}
        nodesConnectable={!readOnly}
        minZoom={0.2}
        maxZoom={2}
        fitView
        fitViewOptions={{ padding: '10%' }}
      >
        <Background gap={24} size={1.2} color={GRID} />
        <Controls showInteractive={false} position="bottom-left" />
      </ReactFlow>
      <Overlay />
    </div>
  );
}
