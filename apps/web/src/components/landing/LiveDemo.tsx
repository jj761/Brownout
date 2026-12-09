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
import { StatusIcon, STATUS_TEXT, type Status } from '../ui/status';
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
    if (el === null || typeof IntersectionObserver === 'undefined') return;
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
          className="demo-window flex h-full flex-col overflow-hidden rounded-lg border border-line-strong bg-bg"
        >
          <div className="flex h-11 shrink-0 items-center gap-3 border-b border-line px-4">
            <span className="text-sm font-medium whitespace-nowrap">Retry Storm</span>
            <span className="text-xs text-muted max-sm:hidden">Live at {SPEED}× speed</span>
            <div
              role="group"
              aria-label="Design"
              className="ml-auto flex h-8 rounded-md border border-line-strong bg-raised p-0.5 text-xs"
            >
              {(['broken', 'fixed'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={variant === v}
                  onClick={() => setVariant(v)}
                  className={cx(
                    'rounded-sm px-2.5 font-medium whitespace-nowrap transition-colors duration-150',
                    variant === v ? 'bg-ink text-bg' : 'text-muted hover:text-ink',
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
              className="tool-btn tool-btn--icon"
            >
              {wanted ? (
                <Pause className="size-4" aria-hidden />
              ) : (
                <Play className="size-4" aria-hidden />
              )}
            </button>
          </div>
          <DemoStatus variant={variant} />
          <div className="relative min-h-0 flex-1 bg-surface">
            <Canvas demo />
          </div>
        </figure>
      </ReactFlowProvider>
    </ControllerContext>
  );
}

function phase(t: number, variant: Variant): string {
  if (t < FAULT_START_MS) return 'Normal traffic, the API at about 60% load';
  if (t < FAULT_END_MS) return 'The database runs 4× slower (20–30 s)';
  return variant === 'broken'
    ? 'Retries keep the system overloaded after the database recovered'
    : 'Backoff, deadlines and a circuit breaker: it recovers within seconds';
}

function DemoStatus({ variant }: { variant: Variant }) {
  const simTime = useRunStore((s) => s.simTime);
  const duration = preset.scenario.durationMs;
  const client = useNodeStats(CLIENT_ID);
  const done = (client?.rootsOkRps ?? 0) + (client?.rootsFailRps ?? 0);
  const success = client && done > 0 ? client.rootsOkRps / done : null;
  const status: Status =
    success === null ? 'neutral' : success >= 0.95 ? 'ok' : success >= 0.5 ? 'warn' : 'fail';
  return (
    <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-5 gap-y-1 border-b border-line px-4 py-2 text-sm">
      <span className="font-medium tabular-nums" data-testid="demo-clock">
        {fmtClock(simTime)}
        <span className="text-xs font-normal text-muted"> / {fmtClock(duration)}</span>
      </span>
      <span className="min-w-0 flex-1 text-muted max-sm:basis-full max-sm:order-last">
        {phase(simTime, variant)}
      </span>
      <span className="flex items-center gap-2 max-sm:ml-auto">
        <span className="text-xs text-muted">Requests succeeding</span>
        <StatusIcon status={status} />
        <span
          className={cx('text-xl font-medium tabular-nums', STATUS_TEXT[status])}
          data-testid="demo-success"
        >
          {success === null ? '–' : `${Math.round(success * 100)}%`}
        </span>
      </span>
    </div>
  );
}
