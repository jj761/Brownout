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
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-96 -translate-x-1/2 -translate-y-1/2 rounded-xl border border-zinc-700 bg-zinc-900 p-5 shadow-2xl">
          <Dialog.Title className="text-base font-semibold">Log in to Brownout</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-zinc-400">
            {reason ?? 'Save designs, share links and enter challenges.'}
          </Dialog.Description>
          <a
            href="/api/auth/github"
            className="mt-4 flex h-9 items-center justify-center gap-2 rounded-lg bg-zinc-100 text-sm font-medium text-zinc-900 hover:opacity-90"
          >
            <LogIn className="size-4" aria-hidden /> Continue with GitHub
          </a>
          {import.meta.env.DEV && (
            <form
              className="mt-4 border-t border-zinc-800 pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                devLogin.mutate(username.trim(), { onSuccess: close });
              }}
            >
              <label htmlFor="dev-username" className="text-xs text-zinc-400">
                Development login (no password)
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  id="dev-username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="username"
                  autoComplete="off"
                  className="h-9 min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-sm outline-none focus:border-amber-500"
                />
                <Button type="submit" disabled={username.trim().length === 0 || devLogin.isPending}>
                  <LogIn className="size-4" aria-hidden /> Dev login
                </Button>
              </div>
              {devLogin.error && (
                <p role="alert" className="mt-2 text-xs text-red-400">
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
