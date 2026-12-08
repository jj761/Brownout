// Header login button, or the user's avatar with a menu once logged in.
import { LogOut, UserRound } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { useLogout, useMe } from '../../api/hooks';
import { Button } from '../ui/ui';
import { openLogin } from './LoginDialog';

const item =
  'flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm text-zinc-200 outline-none select-none data-[highlighted]:bg-zinc-800';

export function UserMenu() {
  const me = useMe();
  const logout = useLogout();
  if (me.isPending) return <div className="h-8 w-20" aria-hidden />;
  const user = me.data ?? null;
  if (user === null) {
    return <Button onClick={() => openLogin()}>Log in</Button>;
  }
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={`Account: ${user.username}`}
          className="flex items-center gap-2 rounded-lg px-2 py-1 text-sm text-zinc-200 hover:bg-zinc-800"
        >
          {user.avatarUrl ? (
            <img src={user.avatarUrl} alt="" className="size-6 rounded-full" />
          ) : (
            <UserRound className="size-5 text-zinc-400" aria-hidden />
          )}
          <span data-testid="current-user">{user.username}</span>
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-50 min-w-40 rounded-lg border border-zinc-700 bg-zinc-900 p-1 shadow-xl shadow-black/40"
        >
          <DropdownMenu.Item asChild className={item}>
            <Link to="/designs">My designs</Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item
            className={item}
            onSelect={() =>
              logout.mutate(undefined, {
                onSuccess: () => toast.success('Logged out'),
                onError: (e) => toast.error(e.message),
              })
            }
          >
            <LogOut className="size-4" aria-hidden /> Log out
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
