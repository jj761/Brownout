// Node card: icon, name, replica dots, utilization and queue bars,
// throughput, a type-specific badge, utilization heat border and validation outline.
import { replicaCount, type DesignNode } from '@brownout/shared';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { Zap } from 'lucide-react';
import { memo } from 'react';
import { NODE_META } from '../../editor/nodeMeta';
import { useNodeStats, type NodeStats } from '../../hooks/useRunData';
import { useEditorStore } from '../../stores/editorStore';
import { useRunStore } from '../../stores/runStore';
import { useValidationStore } from '../../stores/validationStore';
import { compact, cx, fmtMs } from '../ui/ui';
import { openChaosMenu } from './chaosMenuStore';
import { dotState, ReplicaDots, type DotState } from './ReplicaDots';

/** `demo`: shown on the landing page, without the chaos button. */
export type SimNodeData = { nodeId: string; demo?: boolean };
export type SimNodeType = Node<SimNodeData, 'sim'>;

function heat(util: number): string {
  if (util >= 0.85) return 'border-red-500';
  if (util >= 0.6) return 'border-amber-500';
  return 'border-emerald-600';
}

function workersOf(node: DesignNode): number {
  switch (node.type) {
    case 'service':
    case 'cache':
    case 'database':
      return node.config.workers;
    default:
      return 0;
  }
}

/** Queue fill as (length, capacity) for nodes that have a queue. */
function queueOf(node: DesignNode, s: NodeStats): [number, number] | null {
  switch (node.type) {
    case 'service':
    case 'cache':
    case 'database':
      return [s.queueLen, node.config.queueCapacity * Math.max(1, s.replicasTotal)];
    case 'messageQueue':
      return [s.extraA, node.config.maxBacklog];
    default:
      return null;
  }
}

const CB_STATES = ['closed', 'open', 'half-open'];

function badge(node: DesignNode, s: NodeStats): { text: string; tone: string } | null {
  switch (node.type) {
    case 'cache':
      return Number.isFinite(s.extraA)
        ? { text: `hit ${(s.extraA * 100).toFixed(0)}%`, tone: 'text-sky-300' }
        : null;
    case 'messageQueue':
      return {
        text: `backlog ${compact(s.extraA)}${s.extraB > 1000 ? ` · ${fmtMs(s.extraB)}` : ''}`,
        tone: s.extraA > 0 ? 'text-amber-300' : 'text-zinc-400',
      };
    case 'circuitBreaker': {
      const st = CB_STATES[s.extraA] ?? '?';
      return {
        text: st,
        tone:
          st === 'closed' ? 'text-emerald-300' : st === 'open' ? 'text-red-300' : 'text-amber-300',
      };
    }
    case 'rateLimiter':
      return {
        text: `${compact(s.extraA)} tokens`,
        tone: s.extraA < 1 ? 'text-red-300' : 'text-zinc-400',
      };
    case 'database':
      return s.extraA > 0 ? { text: `primary ${s.extraA}`, tone: 'text-amber-300' } : null;
    case 'loadBalancer':
      return { text: `${s.extraA} healthy`, tone: 'text-zinc-400' };
    default:
      return null;
  }
}

function Bar({ value, label, tone }: { value: number; label: string; tone: string }) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div className="flex items-center gap-2">
      <span className="w-8 shrink-0 text-[10px] text-zinc-500">{label}</span>
      <div
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800"
        role="meter"
        aria-label={label}
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className={cx('h-full rounded-full', tone)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function SimNodeImpl({ data, selected }: NodeProps<SimNodeType>) {
  const node = useEditorStore((s) => s.design.nodes.find((n) => n.id === data.nodeId));
  const status = useRunStore((s) => s.status);
  const replicas = useRunStore(
    (s) => s.replicaStates?.nodes.find((n) => n.id === data.nodeId)?.replicas,
  );
  const invalid = useValidationStore((s) => s.nodes[data.nodeId]);
  const stats = useNodeStats(data.nodeId);
  if (node === undefined) return null;
  const meta = NODE_META[node.type];
  const Icon = meta.icon;
  const isClient = node.type === 'client';
  const workers = workersOf(node);
  const dots: DotState[] = replicas
    ? replicas.map((r) => dotState(r, workers))
    : Array.from({ length: replicaCount(node) }, () => 'idle' as const);
  const live = status === 'playing' || status === 'paused';
  const q = stats ? queueOf(node, stats) : null;
  const b = stats ? badge(node, stats) : null;

  return (
    <div
      className={cx(
        'w-52 rounded-xl border-2 bg-zinc-900/95 px-3 py-2 shadow-lg shadow-black/30 transition-colors',
        stats && !isClient ? heat(stats.util) : 'border-zinc-700',
        selected && 'ring-2 ring-amber-400/70 ring-offset-2 ring-offset-zinc-950',
        invalid === 'error' && 'outline-2 outline-offset-2 outline-red-500',
      )}
      data-testid={`node-${node.name}`}
    >
      {!isClient && (
        <Handle
          type="target"
          position={Position.Left}
          className="!size-2.5 !border-zinc-950 !bg-zinc-400"
        />
      )}
      <div className="flex items-center gap-2">
        <Icon className="size-4 shrink-0 text-amber-400" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-sm font-semibold" title={node.name}>
          {node.name}
        </span>
        {!isClient && !data.demo && (
          <button
            type="button"
            aria-label={`Chaos actions for ${node.name}`}
            title={live ? 'Inject a fault' : 'Start the run to inject faults'}
            className="nodrag rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-amber-300"
            onClick={(e) => {
              e.stopPropagation();
              const r = e.currentTarget.getBoundingClientRect();
              openChaosMenu({ kind: 'node', id: node.id }, r.left, r.bottom + 4);
            }}
          >
            <Zap className="size-3.5" aria-hidden />
          </button>
        )}
      </div>
      {!isClient && (
        <div className="mt-1.5 space-y-1">
          <ReplicaDots states={dots} />
          {stats && (
            <>
              <Bar
                value={stats.util}
                label="util"
                tone={
                  stats.util >= 0.85
                    ? 'bg-red-500'
                    : stats.util >= 0.6
                      ? 'bg-amber-500'
                      : 'bg-emerald-500'
                }
              />
              {q && <Bar value={q[1] > 0 ? q[0] / q[1] : 0} label="queue" tone="bg-sky-500" />}
            </>
          )}
        </div>
      )}
      <div className="mt-1.5 flex items-center justify-between gap-2 font-mono text-[11px] text-zinc-400">
        {stats ? (
          <>
            <span>
              {/* The client has no station counters: it reports root requests. */}
              {compact(isClient ? stats.rootsRps : stats.rps)} req/s
              {(isClient ? stats.rootsFailRps : stats.failRps) > 0.5 && (
                <span className="text-red-400">
                  {' '}
                  · {compact(isClient ? stats.rootsFailRps : stats.failRps)} fail
                </span>
              )}
            </span>
            {b ? (
              <span className={b.tone}>{b.text}</span>
            ) : !isClient && Number.isFinite(stats.localP99) ? (
              <span>p99 {fmtMs(stats.localP99)}</span>
            ) : null}
          </>
        ) : (
          <span className="font-sans text-zinc-500">{meta.label}</span>
        )}
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="!size-2.5 !border-zinc-950 !bg-amber-500"
      />
    </div>
  );
}

export const SimNode = memo(SimNodeImpl);
