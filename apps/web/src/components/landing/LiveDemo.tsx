// The landing page's live demo: the Retry Storm preset running read-only at 2×, looping,
// with a before/after switch to the fixed variant. Loaded lazily so the hero paints first.
import { getPreset, type Preset } from '@brownout/shared';
import { ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNodeStats } from '../../hooks/useRunData';
import { ControllerContext } from '../../sim/context';
import { SimController } from '../../sim/SimController';
import { editor } from '../../stores/editorStore';
import { initialRunState, useRunStore } from '../../stores/runStore';
import { summarize, useValidationStore } from '../../stores/validationStore';
import { Canvas } from '../editor/Canvas';
import { runDoc } from '../editor/TopBar';
import { cx, fmtClock } from '../ui/ui';

type Variant = 'broken' | 'fixed';

const SPEED = 2;
/** Pause between the end of one loop and the start of the next. */
const LOOP_PAUSE_MS = 2000;
const FAULT_START_MS = 20_000;
const FAULT_END_MS = 30_000;

const preset = getPreset('retry-storm') as Preset;
const CLIENT_ID = preset.design.nodes.find((n) => n.type === 'client')!.id;

function loadVariant(v: Variant): void {
  const doc = v === 'fixed' ? preset.fixed : preset;
  editor().load(
    { design: doc.design, scenario: doc.scenario },
    { seed: preset.seed, readOnly: true },
  );
}

const reducedMotion = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export default function LiveDemo() {
  const [ctrl] = useState(() => new SimController());
  const [variant, setVariant] = useState<Variant>('broken');
  // Off while the user paused it, or (reduced motion) until they press play.
  const [wanted, setWanted] = useState(() => !reducedMotion());
  const [visible, setVisible] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    useValidationStore.setState(summarize([]));
    ctrl.setSpeed(SPEED);
    return () => {
      ctrl.dispose();
      useRunStore.setState({ ...initialRunState() });
    };
  }, [ctrl]);

  // Load the variant; a switch starts its run from the beginning.
  useEffect(() => {
    loadVariant(variant);
    ctrl.reset();
  }, [ctrl, variant]);

  // Only run while on screen: no work for a demo nobody is looking at.
  useEffect(() => {
    const el = box.current;
    if (el === null) return;
    const io = new IntersectionObserver(([e]) => setVisible(e?.isIntersecting ?? false), {
      threshold: 0.2,
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const running = wanted && visible;
  useEffect(() => {
    if (running) ctrl.play(runDoc);
    else ctrl.pause();
  }, [ctrl, running, variant]);

  // Loop: restart a little while after each run ends.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsub = useRunStore.subscribe((s, prev) => {
      if (s.status !== 'done' || prev.status === 'done') return;
      timer = setTimeout(() => {
        ctrl.reset();
        if (running) ctrl.play(runDoc);
      }, LOOP_PAUSE_MS);
    });
    return () => {
      clearTimeout(timer);
      unsub();
    };
  }, [ctrl, running]);

  return (
    <ControllerContext value={ctrl}>
      <ReactFlowProvider>
        <figure
          ref={box}
          aria-label="Live simulation of the Retry Storm demo"
          className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl shadow-black/40"
        >
          <div className="flex flex-wrap items-center gap-3 border-b border-zinc-800 px-4 py-2.5">
            <span className="text-sm font-semibold">Retry Storm</span>
            <span className="text-xs text-zinc-400">live, {SPEED}× speed</span>
            <div
              role="group"
              aria-label="Design"
              className="ml-auto flex rounded-lg border border-zinc-700 p-0.5 text-xs"
            >
              {(['broken', 'fixed'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={variant === v}
                  onClick={() => setVariant(v)}
                  className={cx(
                    'rounded-md px-2.5 py-1 font-medium',
                    variant === v
                      ? 'bg-zinc-800 text-zinc-50'
                      : 'text-zinc-400 hover:text-zinc-100',
                  )}
                >
                  {v === 'broken' ? 'Before' : 'After the fix'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setWanted((w) => !w)}
              aria-label={wanted ? 'Pause the demo' : 'Play the demo'}
              className="rounded-lg border border-zinc-700 p-1.5 text-zinc-300 hover:bg-zinc-800"
            >
              {wanted ? (
                <Pause className="size-3.5" aria-hidden />
              ) : (
                <Play className="size-3.5" aria-hidden />
              )}
            </button>
          </div>
          <div className="relative h-72 sm:h-80 lg:h-96">
            <Canvas demo />
          </div>
          <DemoStatus variant={variant} />
        </figure>
      </ReactFlowProvider>
    </ControllerContext>
  );
}

function phase(t: number): string {
  if (t < FAULT_START_MS) return 'Normal traffic, the API at about 60% load';
  if (t < FAULT_END_MS) return 'The database runs 4× slower (20–30 s)';
  return 'The slowdown is over';
}

function DemoStatus({ variant }: { variant: Variant }) {
  const simTime = useRunStore((s) => s.simTime);
  const duration = preset.scenario.durationMs;
  const client = useNodeStats(CLIENT_ID);
  const done = (client?.rootsOkRps ?? 0) + (client?.rootsFailRps ?? 0);
  const success = client && done > 0 ? client.rootsOkRps / done : null;
  const tone =
    success === null
      ? 'text-zinc-300'
      : success >= 0.95
        ? 'text-emerald-300'
        : success >= 0.5
          ? 'text-amber-300'
          : 'text-red-300';
  const after = simTime >= FAULT_END_MS;
  return (
    <figcaption className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-zinc-800 px-4 py-3 text-sm">
      <span className="font-mono text-xs text-zinc-400 tabular-nums">
        {fmtClock(simTime)} / {fmtClock(duration)}
      </span>
      <span className="text-zinc-300">{phase(simTime)}</span>
      <span className="ml-auto flex items-baseline gap-2">
        <span className="text-xs text-zinc-400">Requests succeeding</span>
        <span
          className={cx('font-mono text-lg font-semibold tabular-nums', tone)}
          data-testid="demo-success"
        >
          {success === null ? '–' : `${Math.round(success * 100)}%`}
        </span>
      </span>
      {after && (
        <span className="w-full text-xs text-zinc-400">
          {variant === 'broken'
            ? 'Retries keep the system overloaded long after the database recovered.'
            : 'Backoff, deadlines and a circuit breaker: it recovers within seconds.'}
        </span>
      )}
    </figcaption>
  );
}
