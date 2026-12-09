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

export function TopBar({ actions, compact = false }: { actions?: ReactNode; compact?: boolean }) {
  const title = useEditorStore((s) => s.design.meta.title);
  const readOnly = useEditorStore((s) => s.readOnly);
  return (
    <div
      className={
        compact
          ? 'flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b border-line bg-bg py-2 pr-3 pl-2 lg:h-12 lg:py-0'
          : 'flex h-12 shrink-0 items-center gap-2 border-b border-line bg-bg pr-3 pl-2'
      }
    >
      <input
        aria-label="Design title"
        className="h-8 w-56 min-w-0 rounded-sm border border-transparent bg-transparent px-2 text-sm font-medium transition-colors duration-150 outline-none hover:border-line-strong focus-visible:border-action focus-visible:bg-raised"
        value={title}
        readOnly={readOnly}
        maxLength={80}
        onChange={(e) => {
          if (e.target.value.trim().length > 0) editor().setTitle(e.target.value);
        }}
      />
      <ValidationBadge />
      {actions}
      <div
        className={
          compact
            ? 'ml-auto flex items-center gap-2 max-lg:ml-0 max-lg:w-full max-lg:overflow-x-auto'
            : 'ml-auto flex items-center gap-2'
        }
      >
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
      <div className="flex min-w-40 items-baseline justify-end gap-2 px-1" aria-live="off">
        <span className="text-base font-medium tabular-nums" data-testid="sim-clock">
          {fmtClock(simTime)}{' '}
          <span className="text-xs font-normal text-muted">/ {fmtClock(duration)}</span>
        </span>
        <span
          className={cx(
            'text-xs whitespace-nowrap tabular-nums',
            lagging ? 'font-medium text-warn-ink' : 'text-muted',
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
        className="tool-btn--icon"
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
        className="tool-btn--icon"
      >
        <StepForward className="size-4" aria-hidden />
      </Button>
      <select
        aria-label="Speed"
        className="field w-20 text-sm font-medium"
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
        className="tool-btn--icon"
      >
        <RotateCcw className="size-4" aria-hidden />
      </Button>
      <div className="flex h-8 items-center rounded-sm border border-line-strong bg-raised focus-within:border-action">
        <input
          aria-label="Seed"
          title="Seed: the same design, scenario and seed always give the same run"
          className="h-full w-24 bg-transparent px-2 font-mono text-xs outline-none"
          value={seed}
          maxLength={40}
          onChange={(e) => editor().setSeed(e.target.value)}
        />
        <button
          type="button"
          aria-label="Random seed"
          title="Random seed"
          className="grid h-full w-8 place-items-center border-l border-line text-muted transition-colors duration-150 hover:text-ink"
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
  const item = 'menu-item';
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button title="Take a whole zone down">
          <CloudOff className="size-4" aria-hidden /> Zones
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} className="float z-50 min-w-44 p-1">
          {!live && (
            <DropdownMenu.Label className="px-2 py-1.5 text-xs text-muted">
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
