// Share: snapshots the design, scenario, seed and any faults injected during the current
// run, and shows a link that replays the same run for anyone.
import { Check, Copy, Share2 } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { useState } from 'react';
import { toast } from 'sonner';
import { createSnapshot, useMe } from '../../api/hooks';
import { scenarioWithInjected } from '../../editor/share';
import { editor } from '../../stores/editorStore';
import { useRunStore } from '../../stores/runStore';
import { useValidationStore } from '../../stores/validationStore';
import { openLogin } from '../auth/LoginDialog';
import { Button } from '../ui/ui';

type State =
  | { kind: 'closed' }
  | { kind: 'creating' }
  | { kind: 'ready'; url: string; faults: number }
  | { kind: 'failed'; message: string };

export function ShareButton({ designId }: { designId?: string }) {
  const me = useMe();
  const [state, setState] = useState<State>({ kind: 'closed' });
  const [copied, setCopied] = useState(false);

  const share = async () => {
    if (!me.data) {
      openLogin('Log in to create a share link.');
      return;
    }
    if (useValidationStore.getState().errors > 0) {
      toast.error('Fix the design errors before sharing');
      return;
    }
    const st = editor();
    const injected = useRunStore.getState().injected;
    setCopied(false);
    setState({ kind: 'creating' });
    try {
      const slug = await createSnapshot({
        title: st.design.meta.title,
        graph: st.design,
        scenario: scenarioWithInjected(st.scenario, injected),
        seed: st.seed,
        ...(designId === undefined ? {} : { designId }),
      });
      setState({
        kind: 'ready',
        url: `${window.location.origin}/s/${slug}`,
        faults: injected.length,
      });
    } catch (e) {
      setState({ kind: 'failed', message: e instanceof Error ? e.message : 'Sharing failed' });
    }
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      toast.error('Could not copy: select the link and copy it by hand');
    }
  };

  return (
    <>
      <Button onClick={() => void share()} title="Create a link that replays this run">
        <Share2 className="size-4" aria-hidden /> Share
      </Button>
      <Dialog.Root
        open={state.kind !== 'closed'}
        onOpenChange={(o) => (o ? undefined : setState({ kind: 'closed' }))}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-[rgb(11_12_14/0.45)]" />
          <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[28rem] -translate-x-1/2 -translate-y-1/2 float p-6">
            <Dialog.Title className="text-base font-medium tracking-[-0.01em]">
              Share this run
            </Dialog.Title>
            <Dialog.Description className="mt-1 text-sm text-muted">
              Anyone with the link sees this design read-only and can replay the exact run: same
              scenario, same seed.
            </Dialog.Description>
            {state.kind === 'creating' && (
              <p role="status" className="mt-4 text-sm text-muted">
                Creating the link…
              </p>
            )}
            {state.kind === 'failed' && (
              <p role="alert" className="mt-4 text-sm text-fail-ink">
                {state.message}
              </p>
            )}
            {state.kind === 'ready' && (
              <>
                <div className="mt-4 flex gap-2">
                  <input
                    readOnly
                    value={state.url}
                    aria-label="Share link"
                    data-testid="share-url"
                    onFocus={(e) => e.currentTarget.select()}
                    className="field flex-1 font-mono text-xs"
                  />
                  <Button variant="primary" onClick={() => void copy(state.url)}>
                    {copied ? (
                      <Check className="size-4" aria-hidden />
                    ) : (
                      <Copy className="size-4" aria-hidden />
                    )}
                    {copied ? 'Copied' : 'Copy'}
                  </Button>
                </div>
                {state.faults > 0 && (
                  <p className="mt-2 text-xs text-muted">
                    Includes {state.faults} fault{state.faults === 1 ? '' : 's'} injected during
                    this run, replayed at the same moments.
                  </p>
                )}
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
