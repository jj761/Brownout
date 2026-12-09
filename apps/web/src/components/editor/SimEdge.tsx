// Straight edge so the overlay can interpolate dots linearly. Width grows with calls/s,
// the colour moves toward the fail colour with the failure ratio, and past 20% failures
// the line turns dashed, so the state reads without colour. Hover shows the numbers.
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

const IDLE = 'color-mix(in oklab, var(--ink) 35%, transparent)';
/** Failures at which an edge is fully the fail colour and turns dashed. */
const FAIL_AT = 0.2;

function tint(failureRatio: number): string {
  const t = Math.min(1, failureRatio / FAIL_AT);
  if (t <= 0) return IDLE;
  return `color-mix(in oklab, var(--fail) ${Math.round(35 + t * 65)}%, ${IDLE})`;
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
  const failing = invalid === 'error' || (stats !== null && stats.failureRatio >= FAIL_AT);
  const color =
    invalid === 'error'
      ? 'var(--fail)'
      : stats && stats.failureRatio > 0.001
        ? tint(stats.failureRatio)
        : IDLE;
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        interactionWidth={16}
        style={{
          stroke: selected ? 'var(--action)' : color,
          strokeWidth: width,
          strokeDasharray: failing ? '10 6' : undefined,
          transition: 'stroke 300ms var(--ease), stroke-width 300ms var(--ease)',
        }}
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
            <div className="float absolute top-4 left-1/2 -translate-x-1/2 px-2 py-1 text-xs whitespace-nowrap tabular-nums">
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
