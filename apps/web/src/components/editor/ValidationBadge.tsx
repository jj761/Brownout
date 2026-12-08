// Live validation badge: error/warning counts; click to list the issues
// and jump to the node or edge an issue is about.
import { useReactFlow } from '@xyflow/react';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { Popover } from 'radix-ui';
import { editor } from '../../stores/editorStore';
import { useValidationStore } from '../../stores/validationStore';
import { cx } from '../ui/ui';

export function ValidationBadge() {
  const { issues, errors, warnings } = useValidationStore();
  const rf = useReactFlow();
  const focus = (nodeId?: string, edgeId?: string) => {
    if (nodeId) {
      editor().select({ kind: 'node', id: nodeId });
      void rf.fitView({ nodes: [{ id: nodeId }], duration: 300, maxZoom: 1.2 });
    } else if (edgeId) {
      editor().select({ kind: 'edge', id: edgeId });
    }
  };
  const ok = issues.length === 0;
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={ok ? 'Design is valid' : `${errors} errors, ${warnings} warnings`}
          className={cx(
            'flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium',
            errors > 0
              ? 'border-red-900 bg-red-950/50 text-red-300'
              : warnings > 0
                ? 'border-amber-900 bg-amber-950/40 text-amber-300'
                : 'border-zinc-800 text-emerald-400',
          )}
        >
          {ok ? (
            <>
              <CheckCircle2 className="size-3.5" aria-hidden /> Valid
            </>
          ) : (
            <>
              {errors > 0 && (
                <span className="flex items-center gap-1">
                  <XCircle className="size-3.5" aria-hidden /> {errors}
                </span>
              )}
              {warnings > 0 && (
                <span className="flex items-center gap-1">
                  <AlertTriangle className="size-3.5" aria-hidden /> {warnings}
                </span>
              )}
            </>
          )}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          className="z-50 max-h-96 w-96 overflow-y-auto rounded-xl border border-zinc-700 bg-zinc-900 p-2 shadow-xl shadow-black/40"
        >
          {ok ? (
            <p className="p-2 text-sm text-zinc-400">No problems found.</p>
          ) : (
            <ul className="space-y-1">
              {issues.map((i, k) => (
                <li key={k}>
                  <button
                    type="button"
                    onClick={() => focus(i.nodeId, i.edgeId)}
                    className="flex w-full items-start gap-2 rounded-lg p-2 text-left text-sm hover:bg-zinc-800"
                  >
                    {i.severity === 'error' ? (
                      <XCircle className="mt-0.5 size-4 shrink-0 text-red-400" aria-label="Error" />
                    ) : (
                      <AlertTriangle
                        className="mt-0.5 size-4 shrink-0 text-amber-400"
                        aria-label="Warning"
                      />
                    )}
                    <span className="text-zinc-200">{i.message}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
