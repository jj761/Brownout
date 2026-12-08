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
import { useMemo, useState, type DragEvent } from 'react';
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

export function Canvas() {
  const rf = useReactFlow();
  const nodes = useEditorStore((s) => s.design.nodes);
  const edges = useEditorStore((s) => s.design.edges);
  const selection = useEditorStore((s) => s.selection);
  const readOnly = useEditorStore((s) => s.readOnly);
  const [measured, setMeasured] = useState<Record<string, { width: number; height: number }>>({});

  const rfNodes = useMemo<SimNodeType[]>(
    () =>
      nodes.map((n) => {
        const node: SimNodeType = {
          id: n.id,
          type: 'sim',
          position: n.position,
          data: { nodeId: n.id },
          selected: selection?.kind === 'node' && selection.id === n.id,
        };
        const m = measured[n.id];
        if (m) node.measured = m;
        return node;
      }),
    [nodes, selection, measured],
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
        markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: '#a1a1aa' },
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
        fitViewOptions={{ padding: 0.2 }}
      >
        <Background gap={24} size={1} color="#27272a" />
        <Controls showInteractive={false} position="bottom-left" />
      </ReactFlow>
      <Overlay />
    </div>
  );
}
