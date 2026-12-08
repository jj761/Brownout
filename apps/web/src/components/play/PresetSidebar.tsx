// Demo library: the built-in failure modes, each with a fixed variant.
import { listPresets, type Preset } from '@brownout/shared';
import { Flame } from 'lucide-react';
import { SectionTitle, cx } from '../ui/ui';

const PRESETS = listPresets();

export function presetById(id: string | null): Preset | undefined {
  return PRESETS.find((p) => p.id === id);
}

export function PresetSidebar({
  active,
  onLoad,
}: {
  active: string | null;
  onLoad: (p: Preset) => void;
}) {
  return (
    <section aria-label="Demos">
      <SectionTitle>Demos</SectionTitle>
      <ul className="space-y-1">
        {PRESETS.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => onLoad(p)}
              aria-current={active === p.id ? 'true' : undefined}
              className={cx(
                'w-full rounded-lg border px-2.5 py-2 text-left transition-colors',
                active === p.id
                  ? 'border-amber-500/50 bg-amber-500/10'
                  : 'border-transparent hover:border-zinc-800 hover:bg-zinc-900',
              )}
            >
              <span className="flex items-center gap-1.5 text-sm font-medium text-zinc-100">
                <Flame className="size-3.5 text-amber-400" aria-hidden />
                {p.title}
              </span>
              <span className="mt-0.5 block text-[11px] leading-snug text-zinc-500">
                {p.summary}
              </span>
            </button>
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
      className="absolute top-3 left-3 z-20 w-80 rounded-xl border border-zinc-700 bg-zinc-900/95 p-4 shadow-xl shadow-black/40 backdrop-blur"
      role="region"
      aria-label={`${preset.title} explanation`}
    >
      <div className="flex items-start gap-2">
        <h2 className="flex-1 text-sm font-semibold">
          {preset.title}
          {variant === 'fixed' && (
            <span className="ml-2 rounded bg-emerald-950 px-1.5 py-0.5 text-[10px] text-emerald-300">
              fixed
            </span>
          )}
        </h2>
        <button
          type="button"
          aria-label="Close explanation"
          className="text-zinc-500 hover:text-zinc-200"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-zinc-300">
        <span className="font-semibold text-amber-300">Watch: </span>
        {preset.explanation.watch}
      </p>
      <p className="mt-2 text-xs leading-relaxed text-zinc-300">
        <span className="font-semibold text-emerald-300">Fix: </span>
        {preset.explanation.fix}
      </p>
      <button
        type="button"
        onClick={onSwitch}
        className="mt-3 h-7 rounded-lg border border-zinc-700 px-2.5 text-xs font-medium text-zinc-100 hover:bg-zinc-800"
      >
        {variant === 'broken' ? 'Load the fixed variant' : 'Back to the original'}
      </button>
    </div>
  );
}
