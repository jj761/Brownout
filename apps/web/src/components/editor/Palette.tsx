// Component palette: drag a type onto the canvas, or press its button to
// add it at the centre of the view (keyboard-operable).
import { NODE_TYPES, type NodeType } from '@brownout/shared';
import { useReactFlow } from '@xyflow/react';
import { NODE_META } from '../../editor/nodeMeta';
import { editor, useEditorStore } from '../../stores/editorStore';
import { SectionTitle } from '../ui/ui';
import { DRAG_MIME } from './Canvas';

export function Palette({ allowed }: { allowed?: readonly NodeType[] }) {
  const rf = useReactFlow();
  const hasClient = useEditorStore((s) => s.design.nodes.some((n) => n.type === 'client'));
  const types = NODE_TYPES.filter((t) => allowed === undefined || allowed.includes(t));
  const addAtCentre = (type: NodeType) => {
    const pane = document.querySelector('.react-flow')?.getBoundingClientRect();
    const p = pane
      ? rf.screenToFlowPosition({ x: pane.left + pane.width / 2, y: pane.top + pane.height / 2 })
      : { x: 0, y: 0 };
    const n = editor().design.nodes.length;
    editor().addNode(type, { x: p.x - 104 + (n % 4) * 16, y: p.y - 40 + (n % 4) * 16 });
  };
  return (
    <section aria-label="Components">
      <div className="px-4">
        <SectionTitle>Components</SectionTitle>
      </div>
      <ul>
        {types.map((type) => {
          const meta = NODE_META[type];
          const Icon = meta.icon;
          const disabled = type === 'client' && hasClient;
          return (
            <li key={type}>
              <button
                type="button"
                draggable={!disabled}
                disabled={disabled}
                title={
                  disabled
                    ? 'A design has exactly one client'
                    : `${meta.description} Drag onto the canvas, or press to add.`
                }
                onDragStart={(e) => {
                  e.dataTransfer.setData(DRAG_MIME, type);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onClick={() => addAtCentre(type)}
                className="flex w-full cursor-grab items-start gap-3 px-4 py-2 text-left transition-colors duration-150 hover:bg-ink/5 focus-visible:-outline-offset-2 active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-sm border border-line-strong bg-raised">
                  <Icon className="size-4" aria-hidden />
                </span>
                <span>
                  <span className="block text-sm font-medium">{meta.label}</span>
                  <span className="block text-xs text-muted">{meta.description}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
