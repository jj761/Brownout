// Header login button, or the user's avatar with a menu once logged in.
import { LogOut, UserRound } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { useLogout, useMe } from '../../api/hooks';
import { openLogin } from './LoginDialog';

const item = 'menu-item';

/** On the global bar: a 32px control with a light line on the dark ground. */
const onBar =
  'inline-flex h-8 whitespace-nowrap items-center gap-2 rounded-sm border border-white/20 px-3 text-sm font-medium text-header-ink transition-colors duration-150 hover:bg-white/10';

export function UserMenu() {
  const me = useMe();
  const logout = useLogout();
  if (me.isPending) return <div className="h-8 w-20" aria-hidden />;
  const user = me.data ?? null;
  if (user === null) {
    return (
      <button type="button" className={onBar} onClick={() => openLogin()}>
        Log in
      </button>
    );
  }
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={`Account: ${user.username}`}
          className="inline-flex h-8 items-center gap-2 rounded-sm px-2 text-sm font-medium text-header-ink transition-colors duration-150 hover:bg-white/10"
        >
          {user.avatarUrl ? (
            <img src={user.avatarUrl} alt="" className="size-6 rounded-full" />
          ) : (
            <UserRound className="size-4 text-header-muted" aria-hidden />
          )}
          <span
            data-testid="current-user"
            className="max-w-40 truncate whitespace-nowrap max-sm:hidden"
          >
            {user.username}
          </span>
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} className="float z-50 min-w-44 p-1">
          <DropdownMenu.Item asChild className={item}>
            <Link to="/designs">My designs</Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item
            className={item}
            onSelect={() =>
              logout.mutate(undefined, {
                onSuccess: () => toast.success('Logged out'),
                onError: (e) =>
                  toast.error('Could not log out', {
                    description: `${e.message}. Try again in a moment.`,
                  }),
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
