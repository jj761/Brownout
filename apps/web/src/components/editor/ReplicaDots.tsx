// Replica state dots. Each state has a distinct colour AND shape, so the
// state is readable without colour.
import type { ReplicaStateSnapshot } from '@brownout/shared';

export type DotState =
  'idle' | 'up' | 'busy' | 'slow' | 'hung' | 'down' | 'provisioning' | 'draining';

export const DOT_LABELS: Record<DotState, string> = {
  idle: 'not running',
  up: 'up',
  busy: 'busy (> 80% of workers)',
  slow: 'slow',
  hung: 'hung',
  down: 'down',
  provisioning: 'provisioning',
  draining: 'draining',
};

type Replica = ReplicaStateSnapshot['nodes'][number]['replicas'][number];

export function dotState(r: Replica, workers: number): DotState {
  if (r.state === 'down') return 'down';
  if (r.state === 'provisioning') return 'provisioning';
  if (r.state === 'draining') return 'draining';
  if (r.hung) return 'hung';
  if (r.slow) return 'slow';
  if (workers > 0 && r.busy / workers > 0.8) return 'busy';
  return 'up';
}

export function Dot({ state }: { state: DotState }) {
  const common = { width: 12, height: 12, viewBox: '0 0 12 12' } as const;
  let shape;
  switch (state) {
    case 'idle':
      shape = <circle cx="6" cy="6" r="4.5" fill="none" stroke="#52525b" strokeWidth="1.5" />;
      break;
    case 'up':
      shape = <circle cx="6" cy="6" r="5" fill="#22c55e" />;
      break;
    case 'busy':
      shape = (
        <>
          <circle cx="6" cy="6" r="5" fill="#f59e0b" />
          <circle cx="6" cy="6" r="2" fill="#18181b" />
        </>
      );
      break;
    case 'slow':
      shape = (
        <>
          <circle cx="6" cy="6" r="4.5" fill="none" stroke="#f59e0b" strokeWidth="1.5" />
          <path d="M6 1.5 A4.5 4.5 0 0 1 6 10.5 Z" fill="#f59e0b" />
        </>
      );
      break;
    case 'hung':
      shape = (
        <>
          <rect x="1" y="1" width="10" height="10" rx="2" fill="#f97316" />
          <rect x="3.5" y="3.5" width="1.6" height="5" fill="#18181b" />
          <rect x="6.9" y="3.5" width="1.6" height="5" fill="#18181b" />
        </>
      );
      break;
    case 'down':
      shape = (
        <path
          d="M2 2 L10 10 M10 2 L2 10"
          stroke="#ef4444"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      );
      break;
    case 'provisioning':
      shape = (
        <circle
          cx="6"
          cy="6"
          r="4.5"
          fill="none"
          stroke="#60a5fa"
          strokeWidth="1.5"
          strokeDasharray="2 1.6"
        />
      );
      break;
    case 'draining':
      shape = (
        <>
          <circle cx="6" cy="6" r="4.5" fill="none" stroke="#94a3b8" strokeWidth="1.5" />
          <path
            d="M6 3 V8.5 M3.8 6.5 L6 8.7 L8.2 6.5"
            stroke="#94a3b8"
            strokeWidth="1.3"
            fill="none"
          />
        </>
      );
      break;
  }
  return (
    <svg {...common} role="img" aria-label={DOT_LABELS[state]}>
      <title>{DOT_LABELS[state]}</title>
      {shape}
    </svg>
  );
}

/** At most this many dots; more replicas collapse into a "+n". */
const MAX_DOTS = 12;

export function ReplicaDots({ states }: { states: DotState[] }) {
  const shown = states.slice(0, MAX_DOTS);
  return (
    <div className="flex flex-wrap items-center gap-1" aria-label="Replicas">
      {shown.map((s, i) => (
        <Dot key={i} state={s} />
      ))}
      {states.length > MAX_DOTS && (
        <span className="font-mono text-[10px] text-zinc-500">+{states.length - MAX_DOTS}</span>
      )}
    </div>
  );
}
