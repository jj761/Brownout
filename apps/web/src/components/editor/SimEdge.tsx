// Straight edge so the overlay can interpolate dots linearly. Width grows
// with calls/s, colour tints red with the failure ratio; hover shows the numbers.
import {
  BaseEdge,
  EdgeLabelRenderer,
  useInternalNode,
  type Edge,
  type EdgeProps,
  type InternalNode,
} from '@xyflow/react';
import { memo, useState } from 'react';
import { useEdgeStats } from '../../hooks/useRunData';
import { useValidationStore } from '../../stores/validationStore';
import { compact } from '../ui/ui';
import { openChaosMenu } from './chaosMenuStore';

export type SimEdgeData = { edgeId: string };
export type SimEdgeType = Edge<SimEdgeData, 'sim'>;

/** Edge endpoints: right-middle of the source, left-middle of the target (flow coords). */
export function anchor(n: InternalNode, side: 'out' | 'in'): { x: number; y: number } {
  const p = n.internals.positionAbsolute;
  const w = n.measured.width ?? 208;
  const h = n.measured.height ?? 80;
  return { x: side === 'out' ? p.x + w : p.x, y: p.y + h / 2 };
}

function mix(t: number): string {
  // zinc-500 → red-500
  const a = [113, 113, 122];
  const b = [239, 68, 68];
  const c = a.map((v, i) => Math.round(v + (b[i]! - v) * t));
  return `rgb(${c[0]} ${c[1]} ${c[2]})`;
}

function SimEdgeImpl({ id, source, target, selected, data, markerEnd }: EdgeProps<SimEdgeType>) {
  const s = useInternalNode(source);
  const t = useInternalNode(target);
  const stats = useEdgeStats(data?.edgeId ?? id);
  const invalid = useValidationStore((st) => st.edges[id]);
  const [hover, setHover] = useState(false);
  if (!s || !t) return null;
  const a = anchor(s, 'out');
  const b = anchor(t, 'in');
  const path = `M ${a.x},${a.y} L ${b.x},${b.y}`;
  const width = stats ? Math.min(8, 1 + Math.log10(1 + stats.callsPerSec)) : 1.5;
  const color = invalid === 'error' ? '#ef4444' : stats ? mix(stats.failureRatio) : '#71717a';
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        interactionWidth={16}
        style={{ stroke: selected ? '#f59e0b' : color, strokeWidth: width }}
      />
      <EdgeLabelRenderer>
        <div
          className="nodrag nopan pointer-events-auto absolute"
          style={{ transform: `translate(-50%, -50%) translate(${mx}px, ${my}px)` }}
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
          onContextMenu={(e) => {
            e.preventDefault();
            openChaosMenu({ kind: 'edge', id }, e.clientX, e.clientY);
          }}
        >
          <div className="size-4 rounded-full" />
          {(hover || selected) && stats && (
            <div className="absolute top-4 left-1/2 -translate-x-1/2 rounded-md border border-zinc-700 bg-zinc-900/95 px-2 py-1 font-mono text-[10px] whitespace-nowrap text-zinc-300 shadow">
              {compact(stats.callsPerSec)} calls/s · {(stats.failureRatio * 100).toFixed(1)}% fail ·{' '}
              {compact(stats.retriesPerSec)} retries/s
            </div>
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

export const SimEdge = memo(SimEdgeImpl);
