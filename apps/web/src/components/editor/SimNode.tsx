// Node card, laid out as an instrument readout: type badge, name and health glyph; replica
// glyphs; two live figures; failures per second; utilization and queue meters. Health sets
// the border (1px when fine, 2px at warn and fail) and is always carried by a glyph too.
import { replicaCount, type DesignNode } from '@brownout/shared';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { Zap } from 'lucide-react';
import { memo } from 'react';
import { NODE_META } from '../../editor/nodeMeta';
import { useNodeStats, type NodeStats } from '../../hooks/useRunData';
import { useEditorStore } from '../../stores/editorStore';
import { useRunStore } from '../../stores/runStore';
import { useValidationStore } from '../../stores/validationStore';
import { levelStatus, StatusIcon, type Status } from '../ui/status';
import { compact, cx, fmtMs } from '../ui/ui';
import { openChaosMenu } from './chaosMenuStore';
import { dotState, ReplicaDots, type DotState } from './ReplicaDots';

/** `demo`: shown on the landing page, without the chaos button. */
export type SimNodeData = { nodeId: string; demo?: boolean };
export type SimNodeType = Node<SimNodeData, 'sim'>;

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

/** Zeroed stats, to ask whether a type has a queue before the first frame. */
const EMPTY = { queueLen: 0, replicasTotal: 1, extraA: 0 } as NodeStats;

const CB_STATES = ['closed', 'open', 'half-open'] as const;
const CB_TEXT = {
  closed: 'Closed',
  open: 'Open · failing fast',
  'half-open': 'Half-open · probing',
};
const CB_STATUS: Record<string, Status> = { closed: 'ok', open: 'fail', 'half-open': 'warn' };

const STATUS_NAME: Record<Status, string> = {
  ok: 'healthy',
  warn: 'under strain',
  fail: 'failing',
  neutral: 'not running',
};

const BORDER: Record<Status, string> = {
  ok: 'border border-ok p-[11px]',
  warn: 'border-2 border-warn p-[10px]',
  fail: 'border-2 border-fail p-[10px]',
  neutral: 'border border-line-strong p-[11px]',
};

const FILL: Record<Status, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  fail: 'bg-fail hatch',
  neutral: 'bg-neutral',
};

type Figure = { label: string; value: string; unit?: string; bad?: boolean };

/** The second figure: what matters most for this type besides throughput. */
function secondFigure(node: DesignNode, s: NodeStats): Figure | null {
  switch (node.type) {
    case 'cache':
      return Number.isFinite(s.extraA)
        ? { label: 'hit rate', value: (s.extraA * 100).toFixed(0), unit: '%' }
        : null;
    case 'messageQueue':
      return { label: 'backlog', value: compact(s.extraA) };
    case 'rateLimiter':
      return { label: 'tokens', value: compact(s.extraA), bad: s.extraA < 1 };
    case 'loadBalancer':
      return { label: 'healthy', value: String(s.extraA) };
    case 'circuitBreaker':
      return null;
    default:
      return Number.isFinite(s.localP99) ? splitMs('p99', s.localP99) : null;
  }
}

function splitMs(label: string, ms: number): Figure {
  const t = fmtMs(ms);
  const m = /^([\d.,]+)\s*(\D+)$/.exec(t);
  return m ? { label, value: m[1]!, unit: m[2]! } : { label, value: t };
}

function Fig({ f }: { f: Figure }) {
  return (
    <div className={cx('min-w-0', f.bad && 'text-fail-ink')}>
      <span className={cx('block text-xs', f.bad ? 'text-fail-ink' : 'text-muted')}>{f.label}</span>
      <span className="text-[20px] leading-6 font-medium tracking-[-0.01em] tabular-nums">
        {f.value}
      </span>
      {f.unit && (
        <span className={cx('ml-0.5 text-xs', f.bad ? 'text-fail-ink' : 'text-muted')}>
          {f.unit}
        </span>
      )}
    </div>
  );
}

function Meter({ value, label, text }: { value: number; label: string; text: string }) {
  const v = Math.max(0, Math.min(1, value));
  const pct = Math.round(v * 100);
  const st = levelStatus(v);
  return (
    <div className="grid grid-cols-[38px_1fr_auto] items-center gap-2 text-xs tabular-nums">
      <span className="text-muted">{label}</span>
      <div
        className="relative h-1.5 bg-ink/10"
        role="meter"
        aria-label={label}
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className={cx('absolute inset-y-0 left-0', FILL[st])} style={{ width: `${pct}%` }} />
      </div>
      <span className={cx('text-right', st === 'fail' && 'font-medium text-fail-ink')}>{text}</span>
    </div>
  );
}

function health(node: DesignNode, s: NodeStats | null, live: boolean): Status {
  if (!s || !live) return 'neutral';
  if (node.type === 'circuitBreaker') return CB_STATUS[CB_STATES[s.extraA] ?? 'closed'] ?? 'ok';
  const isClient = node.type === 'client';
  const rps = isClient ? s.rootsRps : s.rps;
  const fail = isClient ? s.rootsFailRps : s.failRps;
  const ratio = rps > 0 ? fail / rps : 0;
  const byFail: Status = ratio > 0.2 ? 'fail' : ratio > 0.01 ? 'warn' : 'ok';
  const byUtil = isClient ? 'ok' : levelStatus(s.util);
  const rank = { ok: 0, neutral: 0, warn: 1, fail: 2 };
  return rank[byFail] >= rank[byUtil] ? byFail : byUtil;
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
  const hasRun = stats !== null && status !== 'idle';
  const st = health(node, stats, hasRun);
  const q = stats ? queueOf(node, stats) : null;
  const hasQueue = queueOf(node, EMPTY) !== null;
  const second = stats ? secondFigure(node, stats) : null;
  const cb = node.type === 'circuitBreaker' && stats ? (CB_STATES[stats.extraA] ?? 'closed') : null;
  const failRps = stats ? (isClient ? stats.rootsFailRps : stats.failRps) : 0;
  // The type, unless the name already says it; then the replica count.
  const n = replicaCount(node);
  const sub =
    node.type === 'database' && stats && stats.extraA > 0
      ? `Primary ${stats.extraA}`
      : node.name.toLowerCase() !== meta.label.toLowerCase()
        ? meta.label
        : isClient
          ? 'Traffic source'
          : `${n} replica${n === 1 ? '' : 's'}`;

  return (
    <div
      className={cx(
        'w-46 rounded-md bg-raised transition-[border-color,box-shadow] duration-300',
        BORDER[st],
        selected && 'ring-2 ring-action ring-offset-3 ring-offset-surface',
        invalid === 'error' && 'outline-2 outline-offset-3 outline-fail outline-dashed',
      )}
      data-testid={`node-${node.name}`}
      data-health={st}
    >
      {!isClient && (
        <Handle
          type="target"
          position={Position.Left}
          className="!size-2.5 !rounded-none !border-2 !border-raised !bg-ink"
        />
      )}
      <div className="flex items-center gap-2">
        <span className="grid size-6 shrink-0 place-items-center rounded-sm border border-line-strong bg-bg">
          <Icon className="size-3.5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium" title={node.name}>
            {node.name}
          </span>
          <span className="block truncate text-xs text-muted">{sub}</span>
        </span>
        <StatusIcon status={st} label={`${node.name} ${STATUS_NAME[st]}`} />
      </div>
      {!isClient && (
        <div className="mt-2 flex h-6 items-center justify-between gap-2">
          <ReplicaDots states={dots} />
          {!isClient && !data.demo && (
            <button
              type="button"
              aria-label={`Chaos actions for ${node.name}`}
              title={live ? 'Inject a fault' : 'Start the run to inject faults'}
              className="nodrag grid size-6 place-items-center rounded-sm text-muted transition-colors duration-150 hover:bg-ink/10 hover:text-ink"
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
      )}
      {cb && (
        <div
          className={cx(
            'mt-2.5 inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-xs font-medium',
            cb === 'open'
              ? 'border-fail text-fail-ink'
              : cb === 'half-open'
                ? 'border-warn text-warn-ink'
                : 'border-line-strong',
          )}
        >
          <StatusIcon status={CB_STATUS[cb]!} className="size-3.5" />
          {CB_TEXT[cb]}
        </div>
      )}
      <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-line pt-2">
        <Fig
          f={{
            label: isClient ? 'sent' : 'calls',
            value: stats ? compact(isClient ? stats.rootsRps : stats.rps) : '–',
            unit: 'req/s',
          }}
        />
        {stats
          ? second && <Fig f={second} />
          : !isClient && node.type !== 'circuitBreaker' && <Fig f={{ label: 'p99', value: '–' }} />}
      </div>
      {failRps > 0.5 && (
        <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-fail-ink tabular-nums">
          <StatusIcon status="fail" className="size-3.5" />
          {compact(failRps)} failed/s
        </p>
      )}
      {(workers > 0 || hasQueue) && (
        <div className="mt-2.5 space-y-1.5">
          {workers > 0 && (
            <Meter
              value={stats?.util ?? 0}
              label="util"
              text={stats ? `${Math.round(stats.util * 100)}%` : '–'}
            />
          )}
          {hasQueue && (
            <Meter
              value={q && q[1] > 0 ? q[0] / q[1] : 0}
              label="queue"
              text={q ? `${compact(q[0])}/${compact(q[1])}` : '–'}
            />
          )}
        </div>
      )}
      <Handle
        type="source"
        position={Position.Right}
        className="!size-2.5 !rounded-none !border-2 !border-raised !bg-ink"
      />
    </div>
  );
}

export const SimNode = memo(SimNodeImpl);
