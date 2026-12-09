// Event log: sim log entries; click one to select its node.
import { useEffect, useRef } from 'react';
import { editor } from '../../stores/editorStore';
import { useRunStore } from '../../stores/runStore';
import { StatusIcon } from '../ui/status';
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
      <p className="px-4 py-3 text-sm text-muted">
        No events yet. Faults, health checks, scaling and breaker changes appear here as the run
        goes.
      </p>
    );
  }
  const shown = log.slice(-SHOWN);
  return (
    <ul
      className="h-full overflow-y-auto py-1 text-xs"
      aria-label="Event log"
      data-testid="event-log"
    >
      {shown.map((e, i) => {
        const status = e.level === 'error' ? 'fail' : e.level === 'warn' ? 'warn' : 'neutral';
        return (
          <li key={i} ref={i === shown.length - 1 ? end : undefined}>
            <button
              type="button"
              className="flex min-h-7 w-full items-center gap-3 px-4 text-left transition-colors duration-150 hover:bg-ink/5"
              onClick={() => e.nodeId && editor().select({ kind: 'node', id: e.nodeId })}
            >
              <span className="w-12 shrink-0 text-right text-muted tabular-nums">
                {fmtClock(e.t)}
              </span>
              <StatusIcon status={status} label={e.level} className="size-3.5" />
              <span>{e.message}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
