// Live validation badge: error/warning counts; click to list the issues
// and jump to the node or edge an issue is about.
import { useReactFlow } from '@xyflow/react';
import { Popover } from 'radix-ui';
import { editor } from '../../stores/editorStore';
import { useValidationStore } from '../../stores/validationStore';
import { StatusIcon } from '../ui/status';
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
            'tool-btn gap-2',
            errors > 0
              ? 'border-fail text-fail-ink'
              : warnings > 0
                ? 'border-warn text-warn-ink'
                : 'text-ok-ink',
          )}
        >
          {ok ? (
            <>
              <StatusIcon status="ok" /> Valid
            </>
          ) : (
            <>
              {errors > 0 && (
                <span className="flex items-center gap-1">
                  <StatusIcon status="fail" /> {errors}
                </span>
              )}
              {warnings > 0 && (
                <span className="flex items-center gap-1">
                  <StatusIcon status="warn" /> {warnings}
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
          className="float z-50 max-h-96 w-96 overflow-y-auto p-1"
        >
          {ok ? (
            <p className="p-2 text-sm text-muted">No problems found.</p>
          ) : (
            <ul>
              {issues.map((i, k) => (
                <li key={k}>
                  <button
                    type="button"
                    onClick={() => focus(i.nodeId, i.edgeId)}
                    className="flex w-full items-start gap-2 rounded-sm p-2 text-left text-sm transition-colors duration-150 hover:bg-ink/5"
                  >
                    {i.severity === 'error' ? (
                      <StatusIcon status="fail" label="Error" className="mt-0.5" />
                    ) : (
                      <StatusIcon status="warn" label="Warning" className="mt-0.5" />
                    )}
                    <span>{i.message}</span>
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
