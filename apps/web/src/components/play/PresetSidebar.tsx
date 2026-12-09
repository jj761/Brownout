// Demo library: the built-in failure modes, each with a fixed variant. The active demo's
// explanation opens under it in the sidebar, so it never covers the design on the canvas.
import { listPresets, type Preset } from '@brownout/shared';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { StatusIcon } from '../ui/status';
import { SectionTitle, cx } from '../ui/ui';

const PRESETS = listPresets();

export function presetById(id: string | null): Preset | undefined {
  return PRESETS.find((p) => p.id === id);
}

export function PresetSidebar({
  active,
  onLoad,
  explanation,
}: {
  active: string | null;
  onLoad: (p: Preset) => void;
  /** Shown under the active demo. */
  explanation?: ReactNode;
}) {
  return (
    <section aria-label="Demos">
      <div className="px-4">
        <SectionTitle>Demos</SectionTitle>
      </div>
      <ul>
        {PRESETS.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => onLoad(p)}
              aria-current={active === p.id ? 'true' : undefined}
              className={cx(
                'w-full border-l-2 py-2 pr-4 pl-[14px] text-left transition-colors duration-150',
                active === p.id ? 'border-action bg-ink/5' : 'border-transparent hover:bg-ink/5',
              )}
            >
              <span className="block text-sm font-medium">{p.title}</span>
              <span className="mt-0.5 block text-xs text-muted">{p.summary}</span>
            </button>
            {active === p.id && explanation}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ExplanationCard({
  preset,
  variant,
  onSwitch,
  onClose,
}: {
  preset: Preset;
  variant: 'broken' | 'fixed';
  onSwitch: () => void;
  onClose: () => void;
}) {
  return (
    <div
      className="mx-4 mt-1 mb-3 border-t border-line pt-3 text-xs"
      role="region"
      aria-label={`${preset.title} explanation`}
    >
      <div className="flex items-center gap-2">
        <p className="flex flex-1 items-center gap-1.5 font-medium">
          {variant === 'fixed' ? (
            <>
              <StatusIcon status="ok" className="size-3.5" /> Fixed variant loaded
            </>
          ) : (
            'What to watch'
          )}
        </p>
        <button
          type="button"
          aria-label="Close explanation"
          className="grid size-7 place-items-center rounded-sm text-muted transition-colors duration-150 hover:bg-ink/5 hover:text-ink"
          onClick={onClose}
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <p className="mt-1">{preset.explanation.watch}</p>
      <p className="mt-3 font-medium">How to fix it</p>
      <p className="mt-1">{preset.explanation.fix}</p>
      <button type="button" onClick={onSwitch} className="text-link mt-3 text-xs">
        {variant === 'broken' ? 'Load the fixed variant' : 'Back to the original'}
      </button>
    </div>
  );
}
