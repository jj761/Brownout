// Keyboard shortcuts help, opened with `?` anywhere or from the header.
import { Dialog } from 'radix-ui';
import { useEffect } from 'react';
import { create } from 'zustand';

const useShortcuts = create<{ open: boolean }>(() => ({ open: false }));

export function openShortcuts(): void {
  useShortcuts.setState({ open: true });
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? '⌘' : 'Ctrl';

const GROUPS: { title: string; rows: [keys: string[][], action: string][] }[] = [
  {
    title: 'Simulation',
    rows: [[[['Space']], 'Play or pause the run']],
  },
  {
    title: 'Editing',
    rows: [
      [[['Delete'], ['Backspace']], 'Delete the selected component or connection'],
      [[[MOD, 'Z']], 'Undo'],
      [
        [
          [MOD, 'Y'],
          [MOD, 'Shift', 'Z'],
        ],
        'Redo',
      ],
      [[[MOD, 'S']], 'Save the design (when logged in)'],
      [[['Right-click']], 'Chaos menu for a component or connection'],
    ],
  },
  {
    title: 'General',
    rows: [
      [[['?']], 'Show this help'],
      [[['Esc']], 'Close a dialog or menu'],
    ],
  },
];

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function ShortcutsDialog() {
  const open = useShortcuts((s) => s.open);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      e.preventDefault();
      useShortcuts.setState((s) => ({ open: !s.open }));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <Dialog.Root open={open} onOpenChange={(o) => useShortcuts.setState({ open: o })}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[rgb(11_12_14/0.45)]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[28rem] max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 float p-6">
          <Dialog.Title className="text-base font-medium tracking-[-0.01em]">
            Keyboard shortcuts
          </Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-muted">
            Editor shortcuts work on the canvas, not while typing in a field.
          </Dialog.Description>
          {GROUPS.map((g) => (
            <section key={g.title} className="mt-4">
              <h3 className="mb-2 text-xs font-medium text-muted">{g.title}</h3>
              <dl className="space-y-1.5 text-sm">
                {g.rows.map(([combos, action]) => (
                  <div key={action} className="flex items-center gap-4">
                    <dt className="flex w-48 shrink-0 flex-wrap items-center gap-1">
                      {combos.map((keys, i) => (
                        <span key={keys.join('+')} className="flex items-center gap-1">
                          {i > 0 && <span className="text-xs text-muted">or</span>}
                          {keys.map((k) => (
                            <kbd
                              key={k}
                              className="inline-grid h-6 min-w-6 place-items-center rounded-sm border border-line-strong bg-bg px-1.5 font-sans text-xs font-medium"
                            >
                              {k}
                            </kbd>
                          ))}
                        </span>
                      ))}
                    </dt>
                    <dd>{action}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          <Dialog.Close className="tool-btn mt-6 w-full text-sm">Close</Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
