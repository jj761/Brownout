// Resizable bottom panel with Charts, Event log and Results tabs, plus the
// timeline scrubber once the run is done.
import { Tabs } from 'radix-ui';
import { useState, type PointerEvent } from 'react';
import { useRunStore } from '../../stores/runStore';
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
    <div className="flex items-center gap-3 border-b border-zinc-800 px-3 py-1.5">
      <span className="text-xs text-zinc-400">Timeline</span>
      <input
        type="range"
        aria-label="Scrub the timeline"
        min={0}
        max={duration}
        step={100}
        value={value}
        className="flex-1 accent-amber-500"
        onChange={(e) => useRunStore.setState({ viewTime: Number(e.target.value) })}
      />
      <span className="w-24 text-right font-mono text-xs tabular-nums">{fmtClock(value)}</span>
      <button
        type="button"
        className="text-xs text-zinc-400 underline-offset-2 hover:text-zinc-100 hover:underline disabled:opacity-40"
        disabled={viewTime === null}
        onClick={() => useRunStore.setState({ viewTime: null })}
      >
        End
      </button>
    </div>
  );
}

export function BottomPanel() {
  const [height, setHeight] = useState(260);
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
    'rounded-md px-2.5 py-1 text-xs font-medium text-zinc-400 hover:text-zinc-100 data-[state=active]:bg-zinc-800 data-[state=active]:text-zinc-50';
  return (
    <section
      aria-label="Run output"
      className="flex shrink-0 flex-col border-t border-zinc-800 bg-zinc-950"
      style={{ height }}
    >
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize panel"
        className="h-1.5 shrink-0 cursor-row-resize hover:bg-amber-500/30"
        onPointerDown={startDrag}
      />
      {status === 'done' && <ScrubBar />}
      <Tabs.Root value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
        <Tabs.List className="flex shrink-0 gap-1 px-2 pb-1" aria-label="Run output">
          <Tabs.Trigger value="charts" className={trigger}>
            Charts
          </Tabs.Trigger>
          <Tabs.Trigger value="log" className={trigger}>
            Event log{logCount > 0 && <span className="ml-1 text-zinc-500">{logCount}</span>}
          </Tabs.Trigger>
          <Tabs.Trigger value="results" className={trigger}>
            Results{done && <span className="ml-1 text-emerald-400">●</span>}
          </Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content
          value="charts"
          forceMount
          className="min-h-0 flex-1 px-2 pb-2 data-[state=inactive]:hidden"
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
