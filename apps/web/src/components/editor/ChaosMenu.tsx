// Chaos menu, opened by right-clicking a node or edge or by a node's ⚡
// button. Every action is a live `inject` with no duration (until recovered).
import { replicaCount, type Fault } from '@brownout/shared';
import { DropdownMenu } from 'radix-ui';
import { useController } from '../../sim/context';
import { useEditorStore } from '../../stores/editorStore';
import { useRunStore } from '../../stores/runStore';
import { useChaosMenu } from './chaosMenuStore';

const item =
  'flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm text-zinc-200 outline-none select-none data-[disabled]:cursor-default data-[disabled]:text-zinc-600 data-[highlighted]:bg-zinc-800';
const content =
  'z-50 min-w-48 rounded-lg border border-zinc-700 bg-zinc-900 p-1 shadow-xl shadow-black/40';

function touches(f: Fault, id: string): boolean {
  return ('nodeId' in f && f.nodeId === id) || (f.kind === 'partition' && f.edgeId === id);
}

export function ChaosMenu() {
  const { open, x, y, target } = useChaosMenu();
  const ctrl = useController();
  const status = useRunStore((s) => s.status);
  const injected = useRunStore((s) => s.injected);
  const design = useEditorStore((s) => s.design);
  const close = () => useChaosMenu.setState({ open: false });
  const live = status === 'playing' || status === 'paused';
  const active = target
    ? injected.filter((f) => f.clearedAtMs === null && touches(f.fault, target.id))
    : [];
  const inject = (fault: Fault) => {
    ctrl.inject(fault);
    close();
  };

  let body = null;
  if (target?.kind === 'node') {
    const node = design.nodes.find((n) => n.id === target.id);
    if (node && node.type !== 'client') {
      const n = replicaCount(node);
      const reps = Array.from({ length: n }, (_, i) => i);
      const sub = (label: string, make: (r: number | 'all') => Fault) => (
        <DropdownMenu.Sub>
          <DropdownMenu.SubTrigger className={item} disabled={!live}>
            {label} <span className="ml-auto text-zinc-500">▸</span>
          </DropdownMenu.SubTrigger>
          <DropdownMenu.Portal>
            <DropdownMenu.SubContent className={content} sideOffset={4}>
              {reps.map((r) => (
                <DropdownMenu.Item key={r} className={item} onSelect={() => inject(make(r))}>
                  Replica {r}
                </DropdownMenu.Item>
              ))}
              {n > 1 && (
                <DropdownMenu.Item className={item} onSelect={() => inject(make('all'))}>
                  All replicas
                </DropdownMenu.Item>
              )}
            </DropdownMenu.SubContent>
          </DropdownMenu.Portal>
        </DropdownMenu.Sub>
      );
      body = (
        <>
          <DropdownMenu.Label className="px-2 py-1 text-xs text-zinc-500">
            {live ? `Chaos: ${node.name}` : 'Start the run to inject faults'}
          </DropdownMenu.Label>
          {sub('Crash replica', (r) => ({ kind: 'crash', nodeId: node.id, replica: r }))}
          <DropdownMenu.Item
            className={item}
            disabled={!live}
            onSelect={() => inject({ kind: 'crash', nodeId: node.id, replica: 'all' })}
          >
            Crash all
          </DropdownMenu.Item>
          {sub('Hang replica', (r) => ({ kind: 'hang', nodeId: node.id, replica: r }))}
          {sub('Slow ×5', (r) => ({ kind: 'slow', nodeId: node.id, replica: r, multiplier: 5 }))}
          <DropdownMenu.Item
            className={item}
            disabled={!live}
            onSelect={() => inject({ kind: 'errorRate', nodeId: node.id, fraction: 0.2 })}
          >
            Error 20%
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 h-px bg-zinc-800" />
          <DropdownMenu.Item
            className={item}
            disabled={!live || active.length === 0}
            onSelect={() => {
              for (const f of active) ctrl.clearFault(f.faultId);
              close();
            }}
          >
            Recover all{active.length > 0 ? ` (${active.length})` : ''}
          </DropdownMenu.Item>
        </>
      );
    }
  } else if (target?.kind === 'edge') {
    const partitioned = active.filter((f) => f.fault.kind === 'partition');
    body = (
      <>
        <DropdownMenu.Label className="px-2 py-1 text-xs text-zinc-500">
          {live ? 'Network' : 'Start the run to inject faults'}
        </DropdownMenu.Label>
        {partitioned.length === 0 ? (
          <DropdownMenu.Item
            className={item}
            disabled={!live}
            onSelect={() => inject({ kind: 'partition', edgeId: target.id })}
          >
            Partition
          </DropdownMenu.Item>
        ) : (
          <DropdownMenu.Item
            className={item}
            disabled={!live}
            onSelect={() => {
              for (const f of partitioned) ctrl.clearFault(f.faultId);
              close();
            }}
          >
            Heal
          </DropdownMenu.Item>
        )}
      </>
    );
  }

  return (
    <DropdownMenu.Root
      open={open && body !== null}
      onOpenChange={(o) => !o && close()}
      modal={false}
    >
      <DropdownMenu.Trigger asChild>
        <span
          aria-hidden
          className="pointer-events-none fixed size-0"
          style={{ left: x, top: y }}
        />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className={content} align="start" sideOffset={2}>
          {body}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
