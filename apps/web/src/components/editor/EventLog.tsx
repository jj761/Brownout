// Event log: sim log entries; click one to select its node.
import { AlertTriangle, Info, XCircle } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { editor } from '../../stores/editorStore';
import { useRunStore } from '../../stores/runStore';
import { fmtClock } from '../ui/ui';

const SHOWN = 500;

export function EventLog() {
  const log = useRunStore((s) => s.log);
  const end = useRef<HTMLLIElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [log.length]);
  if (log.length === 0) {
    return (
      <p className="p-3 text-sm text-zinc-500">
        No events yet. Faults, health checks, scaling and breaker changes show up here.
      </p>
    );
  }
  const shown = log.slice(-SHOWN);
  return (
    <ul
      className="h-full overflow-y-auto font-mono text-xs"
      aria-label="Event log"
      data-testid="event-log"
    >
      {shown.map((e, i) => {
        const Icon = e.level === 'error' ? XCircle : e.level === 'warn' ? AlertTriangle : Info;
        const tone =
          e.level === 'error'
            ? 'text-red-400'
            : e.level === 'warn'
              ? 'text-amber-400'
              : 'text-sky-400';
        return (
          <li key={i} ref={i === shown.length - 1 ? end : undefined}>
            <button
              type="button"
              className="flex w-full items-center gap-2 px-3 py-1 text-left hover:bg-zinc-900"
              onClick={() => e.nodeId && editor().select({ kind: 'node', id: e.nodeId })}
            >
              <span className="w-14 shrink-0 text-zinc-500 tabular-nums">{fmtClock(e.t)}</span>
              <Icon className={`size-3.5 shrink-0 ${tone}`} aria-label={e.level} />
              <span className="text-zinc-200">{e.message}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
