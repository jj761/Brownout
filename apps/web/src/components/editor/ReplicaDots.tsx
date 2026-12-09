// Replica state glyphs. Each state has its own colour AND its own shape, so the state
// reads without colour: a filled square is up, a hollow centre busy, a half-filled square
// slow, pause bars hung, a cross down, a dashed outline provisioning, an arrow draining.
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

const KNOCK = 'var(--raised)';

export function Dot({ state }: { state: DotState }) {
  let shape;
  switch (state) {
    case 'idle':
      shape = (
        <rect
          x="1.75"
          y="1.75"
          width="8.5"
          height="8.5"
          fill="none"
          stroke="var(--neutral)"
          strokeOpacity="0.6"
          strokeWidth="1.5"
        />
      );
      break;
    case 'up':
      shape = <rect x="1" y="1" width="10" height="10" fill="var(--ok)" />;
      break;
    case 'busy':
      shape = (
        <>
          <rect x="1" y="1" width="10" height="10" fill="var(--warn)" />
          <rect x="4" y="4" width="4" height="4" fill={KNOCK} />
        </>
      );
      break;
    case 'slow':
      shape = (
        <>
          <rect
            x="1.75"
            y="1.75"
            width="8.5"
            height="8.5"
            fill="none"
            stroke="var(--warn)"
            strokeWidth="1.5"
          />
          <rect x="1" y="1" width="5" height="10" fill="var(--warn)" />
        </>
      );
      break;
    case 'hung':
      shape = (
        <>
          <rect x="1" y="1" width="10" height="10" fill="var(--fail)" />
          <rect x="3.6" y="3.3" width="1.6" height="5.4" fill={KNOCK} />
          <rect x="6.8" y="3.3" width="1.6" height="5.4" fill={KNOCK} />
        </>
      );
      break;
    case 'down':
      shape = <path d="M2 2 L10 10 M10 2 L2 10" stroke="var(--fail)" strokeWidth="2.2" />;
      break;
    case 'provisioning':
      shape = (
        <rect
          x="1.75"
          y="1.75"
          width="8.5"
          height="8.5"
          fill="none"
          stroke="var(--neutral)"
          strokeWidth="1.5"
          strokeDasharray="2.2 1.6"
        />
      );
      break;
    case 'draining':
      shape = (
        <>
          <rect
            x="1.75"
            y="1.75"
            width="8.5"
            height="8.5"
            fill="none"
            stroke="var(--neutral)"
            strokeWidth="1.5"
          />
          <path
            d="M6 3.4 V8 M4.2 6.3 L6 8.1 L7.8 6.3"
            stroke="var(--neutral)"
            strokeWidth="1.3"
            fill="none"
          />
        </>
      );
      break;
  }
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" role="img" aria-label={DOT_LABELS[state]}>
      <title>{DOT_LABELS[state]}</title>
      {shape}
    </svg>
  );
}

/** At most this many glyphs; more replicas collapse into a "+n". */
const MAX_DOTS = 12;

export function ReplicaDots({ states }: { states: DotState[] }) {
  const shown = states.slice(0, MAX_DOTS);
  return (
    <div className="flex flex-wrap items-center gap-1" aria-label="Replicas">
      {shown.map((s, i) => (
        <Dot key={i} state={s} />
      ))}
      {states.length > MAX_DOTS && (
        <span className="text-xs text-muted tabular-nums">+{states.length - MAX_DOTS}</span>
      )}
    </div>
  );
}
