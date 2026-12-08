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
      <SectionTitle>Components</SectionTitle>
      <ul className="space-y-1">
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
                className="flex w-full cursor-grab items-start gap-2.5 rounded-lg border border-transparent px-2 py-1.5 text-left hover:border-zinc-800 hover:bg-zinc-900 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Icon className="mt-0.5 size-4 shrink-0 text-amber-400" aria-hidden />
                <span>
                  <span className="block text-sm text-zinc-200">{meta.label}</span>
                  <span className="block text-[11px] leading-snug text-zinc-500">
                    {meta.description}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
