// The editor layout: top bar, left column, canvas with the live overlay,
// bottom panel and inspector. Owns the SimController for its lifetime.
import { validateChallengeDesign, validateDesign } from '@brownout/shared';
import { ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Monitor } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { useEditorKeys } from '../../hooks/useEditorKeys';
import { ControllerContext } from '../../sim/context';
import { createSimWorker, SimController, TRACED_ROOTS_PER_SEC } from '../../sim/SimController';
import { useEditorStore } from '../../stores/editorStore';
import { initialRunState, useRunStore } from '../../stores/runStore';
import { summarize, useValidationStore } from '../../stores/validationStore';
import { BottomPanel } from './BottomPanel';
import { Canvas } from './Canvas';
import { ChaosMenu } from './ChaosMenu';
import { Inspector } from './Inspector';
import { TopBar } from './TopBar';

const VALIDATE_DEBOUNCE_MS = 150;

export interface EditorShellProps {
  /** Left column content (presets, palette). */
  left?: ReactNode;
  /** Floating content over the canvas (explanation cards). */
  canvasExtras?: ReactNode;
  /** Extra top-bar actions (Save, Share). */
  actions?: ReactNode;
  onSave?: () => void;
}

export function EditorShell(props: EditorShellProps) {
  return (
    <ReactFlowProvider>
      <EditorInner {...props} />
    </ReactFlowProvider>
  );
}

/** Dev only: `?traceRate=1500` traces more roots, to measure the overlay with ~2k dots. */
function devTraceRate(): number {
  if (!import.meta.env.DEV) return TRACED_ROOTS_PER_SEC;
  const n = Number(new URLSearchParams(window.location.search).get('traceRate'));
  return Number.isFinite(n) && n > 0 ? n : TRACED_ROOTS_PER_SEC;
}

function EditorInner({ left, canvasExtras, actions, onSave }: EditorShellProps) {
  const [ctrl] = useState(() => new SimController(createSimWorker, devTraceRate()));
  const design = useEditorStore((s) => s.design);
  const scenario = useEditorStore((s) => s.scenario);
  const challenge = useEditorStore((s) => s.challenge);

  useEffect(
    () => () => {
      ctrl.dispose();
      useRunStore.setState({ ...initialRunState() });
    },
    [ctrl],
  );

  // Editing stops and resets the run; chaos is the only live mutation.
  useEffect(
    () =>
      useEditorStore.subscribe((s, prev) => {
        if (s.simRevision === prev.simRevision || !ctrl.hasRun) return;
        const was = useRunStore.getState().status;
        ctrl.reset();
        if (was === 'playing' || was === 'paused') toast('Design changed — simulation reset');
      }),
    [ctrl],
  );

  useEffect(
    () =>
      useRunStore.subscribe((s, prev) => {
        if (s.error !== null && s.error !== prev.error) {
          toast.error(s.error, {
            description: s.issues.find((i) => i.severity === 'error')?.message,
          });
        }
      }),
    [],
  );

  useEffect(() => {
    const t = setTimeout(() => {
      const issues = validateDesign(design, scenario);
      if (challenge !== null) issues.push(...validateChallengeDesign(design, challenge));
      useValidationStore.setState(summarize(issues));
    }, VALIDATE_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [design, scenario, challenge]);

  useEditorKeys(ctrl, onSave);

  return (
    <ControllerContext value={ctrl}>
      <div className="hidden h-full flex-col lg:flex">
        <TopBar actions={actions} />
        <div className="flex min-h-0 flex-1">
          {left && (
            <aside className="w-64 shrink-0 space-y-6 overflow-y-auto border-r border-zinc-800 bg-zinc-950 p-3">
              {left}
            </aside>
          )}
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="relative min-h-0 flex-1">
              <Canvas />
              {canvasExtras}
            </div>
            <BottomPanel />
          </div>
          <Inspector />
        </div>
        <ChaosMenu />
      </div>
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center lg:hidden">
        <Monitor className="size-8 text-zinc-500" aria-hidden />
        <p className="max-w-sm text-sm text-zinc-400">
          The editor needs a larger screen (at least 1024 px wide). Open Brownout on a laptop or
          desktop to build and run designs.
        </p>
      </div>
    </ControllerContext>
  );
}
