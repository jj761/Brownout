// Resizable bottom panel with Charts, Event log and Results tabs, plus the
// timeline scrubber once the run is done.
import { Tabs } from 'radix-ui';
import { useState, type PointerEvent } from 'react';
import { useRunStore } from '../../stores/runStore';
import { StatusIcon } from '../ui/status';
import { fmtClock } from '../ui/ui';
import { Charts } from './Charts';
import { EventLog } from './EventLog';
import { Results } from './Results';

const MIN_H = 140;
const MAX_H = 600;

function ScrubBar() {
  const duration = useRunStore((s) => s.durationMs);
  const viewTime = useRunStore((s) => s.viewTime);
  const value = viewTime ?? duration;
  return (
    <div className="flex h-10 shrink-0 items-center gap-3 border-b border-line px-4">
      <span className="text-xs font-medium text-muted">Timeline</span>
      <input
        type="range"
        aria-label="Scrub the timeline"
        min={0}
        max={duration}
        step={100}
        value={value}
        className="flex-1 accent-(--action)"
        onChange={(e) => useRunStore.setState({ viewTime: Number(e.target.value) })}
      />
      <span className="w-16 text-right text-sm font-medium tabular-nums">{fmtClock(value)}</span>
      <button
        type="button"
        className="tool-btn h-7 px-2"
        disabled={viewTime === null}
        onClick={() => useRunStore.setState({ viewTime: null })}
      >
        End
      </button>
    </div>
  );
}

export function BottomPanel() {
  const [height, setHeight] = useState(232);
  const [tab, setTab] = useState('charts');
  const status = useRunStore((s) => s.status);
  const logCount = useRunStore((s) => s.log.length);
  const done = useRunStore((s) => s.summary !== null);
  const startDrag = (e: PointerEvent<HTMLDivElement>) => {
    const y0 = e.clientY;
    const h0 = height;
    const move = (ev: globalThis.PointerEvent) =>
      setHeight(Math.min(MAX_H, Math.max(MIN_H, h0 + y0 - ev.clientY)));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const trigger =
    'relative flex h-10 items-center gap-1.5 text-sm font-medium text-muted transition-colors duration-150 hover:text-ink data-[state=active]:text-ink data-[state=active]:after:absolute data-[state=active]:after:inset-x-0 data-[state=active]:after:-bottom-px data-[state=active]:after:h-0.5 data-[state=active]:after:bg-ink';
  return (
    <section
      aria-label="Run output"
      className="relative flex shrink-0 flex-col border-t border-line bg-bg"
      style={{ height }}
    >
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize panel"
        className="absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize transition-colors duration-150 hover:bg-action/30"
        onPointerDown={startDrag}
      />
      {status === 'done' && <ScrubBar />}
      <Tabs.Root value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
        <Tabs.List
          className="flex shrink-0 gap-5 border-b border-line px-4"
          aria-label="Run output"
        >
          <Tabs.Trigger value="charts" className={trigger}>
            Charts
          </Tabs.Trigger>
          <Tabs.Trigger value="log" className={trigger}>
            Event log
            {logCount > 0 && (
              <span className="rounded-sm bg-ink/10 px-1.5 text-xs text-ink tabular-nums">
                {logCount}
              </span>
            )}
          </Tabs.Trigger>
          <Tabs.Trigger value="results" className={trigger}>
            Results
            {done && <StatusIcon status="ok" label="Run finished" className="size-3.5" />}
          </Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content
          value="charts"
          forceMount
          className="min-h-0 flex-1 data-[state=inactive]:hidden"
        >
          <Charts />
        </Tabs.Content>
        <Tabs.Content value="log" className="min-h-0 flex-1">
          <EventLog />
        </Tabs.Content>
        <Tabs.Content value="results" className="min-h-0 flex-1">
          <Results />
        </Tabs.Content>
      </Tabs.Root>
    </section>
  );
}
