// Login dialog: GitHub, plus a username-only dev login in development. Any component can
// open it (e.g. "Fork" while logged out) through `openLogin`.
import { LogIn } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { useState } from 'react';
import { create } from 'zustand';
import { useDevLogin } from '../../api/hooks';
import { Button } from '../ui/ui';

const useLoginDialog = create<{ open: boolean; reason: string | null }>(() => ({
  open: false,
  reason: null,
}));

export function openLogin(reason?: string): void {
  useLoginDialog.setState({ open: true, reason: reason ?? null });
}

export function LoginDialog() {
  const { open, reason } = useLoginDialog();
  const devLogin = useDevLogin();
  const [username, setUsername] = useState('');
  const close = () => useLoginDialog.setState({ open: false, reason: null });

  return (
    <Dialog.Root open={open} onOpenChange={(o) => (o ? undefined : close())}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[rgb(11_12_14/0.45)]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-96 -translate-x-1/2 -translate-y-1/2 float p-6">
          <Dialog.Title className="text-base font-medium tracking-[-0.01em]">
            Log in to Brownout
          </Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-muted">
            {reason ?? 'Save designs, share links and enter challenges.'}
          </Dialog.Description>
          <a
            href="/api/auth/github"
            className="tool-btn tool-btn--primary mt-5 h-10 w-full text-sm"
          >
            <LogIn className="size-4" aria-hidden /> Continue with GitHub
          </a>
          {import.meta.env.DEV && (
            <form
              className="mt-4 border-t border-line pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                devLogin.mutate(username.trim(), { onSuccess: close });
              }}
            >
              <label htmlFor="dev-username" className="text-xs font-medium">
                Development login (no password)
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  id="dev-username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="username"
                  autoComplete="off"
                  className="field flex-1"
                />
                <Button type="submit" disabled={username.trim().length === 0 || devLogin.isPending}>
                  <LogIn className="size-4" aria-hidden /> Dev login
                </Button>
              </div>
              {devLogin.error && (
                <p role="alert" className="mt-2 text-xs text-fail-ink">
                  {devLogin.error.message}
                </p>
              )}
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
