// Editor top bar: title, validation badge, extra actions (Save/Share in
// later milestones) and the run controls.
import type { SimSpeed } from '@brownout/shared';
import { CloudOff, Dices, Pause, Play, RotateCcw, StepForward } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { ZONE_NAMES } from '../../editor/faults';
import { useController } from '../../sim/context';
import { editor, useEditorStore } from '../../stores/editorStore';
import { SPEEDS, useRunStore } from '../../stores/runStore';
import { useValidationStore } from '../../stores/validationStore';
import { Button, compact, cx, fmtClock } from '../ui/ui';
import { ValidationBadge } from './ValidationBadge';

export function runDoc() {
  const s = editor();
  return { design: s.design, scenario: s.scenario, seed: s.seed };
}

/** Starts or resumes the run, unless the design has errors. */
export function playOrExplain(ctrl: ReturnType<typeof useController>): void {
  const v = useValidationStore.getState();
  if (v.errors > 0) {
    toast.error('Fix the design errors first', {
      description: v.issues.find((i) => i.severity === 'error')?.message,
    });
    return;
  }
  ctrl.play(runDoc);
}

function speedLabel(s: SimSpeed): string {
  return s === 'max' ? 'Max' : `${s}×`;
}

export function TopBar({ actions }: { actions?: ReactNode }) {
  const title = useEditorStore((s) => s.design.meta.title);
  const readOnly = useEditorStore((s) => s.readOnly);
  return (
    <div className="flex h-12 shrink-0 items-center gap-3 border-b border-zinc-800 bg-zinc-950 px-3">
      <input
        aria-label="Design title"
        className="h-8 w-56 min-w-0 rounded-md border border-transparent bg-transparent px-2 text-sm font-semibold outline-none hover:border-zinc-800 focus:border-amber-500"
        value={title}
        readOnly={readOnly}
        maxLength={80}
        onChange={(e) => {
          if (e.target.value.trim().length > 0) editor().setTitle(e.target.value);
        }}
      />
      <ValidationBadge />
      {actions}
      <div className="ml-auto flex items-center gap-2">
        <ZoneMenu />
        <RunControls />
      </div>
    </div>
  );
}

function RunControls() {
  const ctrl = useController();
  const status = useRunStore((s) => s.status);
  const speed = useRunStore((s) => s.speed);
  const simTime = useRunStore((s) => s.simTime);
  const duration = useEditorStore((s) => s.scenario.durationMs);
  const effective = useRunStore((s) => s.effectiveSpeed);
  const eventsPerSec = useRunStore((s) => s.eventsPerSec);
  const lagging = useRunStore((s) => s.lagging);
  const seed = useEditorStore((s) => s.seed);
  const errors = useValidationStore((s) => s.errors);
  const playing = status === 'playing';
  return (
    <div className="flex items-center gap-2">
      <div className="flex flex-col items-end leading-tight" aria-live="off">
        <span className="font-mono text-sm tabular-nums" data-testid="sim-clock">
          {fmtClock(simTime)} <span className="text-zinc-500">/ {fmtClock(duration)}</span>
        </span>
        <span
          className={cx(
            'font-mono text-[10px] tabular-nums',
            lagging ? 'text-amber-400' : 'text-zinc-500',
          )}
          data-testid="sim-status"
          data-status={status}
        >
          {playing
            ? `${effective.toFixed(effective < 10 ? 1 : 0)}× · ${compact(eventsPerSec)} ev/s${lagging ? ' · lagging' : ''}`
            : status}
        </span>
      </div>
      <Button
        variant="primary"
        aria-label={playing ? 'Pause' : 'Play'}
        title={errors > 0 ? 'The design has errors' : playing ? 'Pause (Space)' : 'Play (Space)'}
        onClick={() => (playing ? ctrl.pause() : playOrExplain(ctrl))}
        className="w-9 px-0"
      >
        {playing ? (
          <Pause className="size-4" aria-hidden />
        ) : (
          <Play className="size-4" aria-hidden />
        )}
      </Button>
      <Button
        aria-label="Step 1 second"
        title="Step +1 s"
        disabled={errors > 0}
        onClick={() => ctrl.step(runDoc, 1000)}
        className="w-9 px-0"
      >
        <StepForward className="size-4" aria-hidden />
      </Button>
      <select
        aria-label="Speed"
        className="h-8 rounded-lg border border-zinc-700 bg-zinc-900 px-2 text-sm"
        value={String(speed)}
        onChange={(e) => ctrl.setSpeed(e.target.value === 'max' ? 'max' : Number(e.target.value))}
      >
        {SPEEDS.map((s) => (
          <option key={String(s)} value={String(s)}>
            {speedLabel(s)}
          </option>
        ))}
      </select>
      <Button
        aria-label="Reset"
        title="Reset the run"
        disabled={status === 'idle'}
        onClick={() => ctrl.reset()}
        className="w-9 px-0"
      >
        <RotateCcw className="size-4" aria-hidden />
      </Button>
      <div className="flex items-center rounded-lg border border-zinc-700 bg-zinc-900">
        <input
          aria-label="Seed"
          title="Seed: the same design, scenario and seed always give the same run"
          className="h-8 w-24 bg-transparent px-2 font-mono text-xs outline-none"
          value={seed}
          maxLength={40}
          onChange={(e) => editor().setSeed(e.target.value)}
        />
        <button
          type="button"
          aria-label="Random seed"
          title="Random seed"
          className="h-8 px-2 text-zinc-400 hover:text-zinc-100"
          onClick={() => editor().setSeed(Math.random().toString(36).slice(2, 8))}
        >
          <Dices className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}

function ZoneMenu() {
  const ctrl = useController();
  const status = useRunStore((s) => s.status);
  const injected = useRunStore((s) => s.injected);
  const live = status === 'playing' || status === 'paused';
  const item =
    'flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm text-zinc-200 outline-none select-none data-[disabled]:text-zinc-600 data-[highlighted]:bg-zinc-800';
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button variant="ghost" aria-label="Zone outage" title="Zone outage">
          <CloudOff className="size-4" aria-hidden /> Zones
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-50 min-w-44 rounded-lg border border-zinc-700 bg-zinc-900 p-1 shadow-xl shadow-black/40"
        >
          {!live && (
            <DropdownMenu.Label className="px-2 py-1 text-xs text-zinc-500">
              Start the run first
            </DropdownMenu.Label>
          )}
          {ZONE_NAMES.map((z, i) => {
            const active = injected.filter(
              (f) => f.clearedAtMs === null && f.fault.kind === 'zoneOutage' && f.fault.zone === i,
            );
            return active.length > 0 ? (
              <DropdownMenu.Item
                key={z}
                className={item}
                disabled={!live}
                onSelect={() => active.forEach((f) => ctrl.clearFault(f.faultId))}
              >
                Restore zone {z}
              </DropdownMenu.Item>
            ) : (
              <DropdownMenu.Item
                key={z}
                className={item}
                disabled={!live}
                onSelect={() => ctrl.inject({ kind: 'zoneOutage', zone: i as 0 | 1 | 2 })}
              >
                Zone {z} outage
              </DropdownMenu.Item>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
