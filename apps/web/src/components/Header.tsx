// The global bar: 44px on the deepest ground in both themes, the mark and name on the left,
// the three destinations in the middle, the shortcuts, theme and account controls on the
// right. Under 640px the destinations move into a full-screen menu. On the landing page the
// bar is fixed over the top of each screen.
import { Keyboard, Menu, Moon, Sun, X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { useState } from 'react';
import { Link, NavLink } from 'react-router';
import { useThemeStore } from '../stores/themeStore';
import { UserMenu } from './auth/UserMenu';
import { openShortcuts } from './ShortcutsDialog';
import { cx, Mark } from './ui/ui';

const navItems = [
  { to: '/play', label: 'Play' },
  { to: '/challenges', label: 'Challenges' },
  { to: '/designs', label: 'My designs' },
];

const iconButton =
  'grid size-8 place-items-center rounded-sm text-header-muted transition-colors duration-150 hover:bg-white/10 hover:text-header-ink';

export function Header({ fixed = false }: { fixed?: boolean }) {
  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggle);
  return (
    <header
      className={cx(
        'nav grid h-11 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 bg-header sm:gap-4 px-4 text-header-ink',
        fixed && 'fixed inset-x-0 top-0 z-40',
      )}
    >
      <a href="#main" className="skip-link">
        Skip to the content
      </a>
      <Link
        to="/"
        className="flex items-center gap-2 justify-self-start text-base font-medium tracking-[-0.01em] text-header-ink"
      >
        <Mark />
        <span>Brownout</span>
      </Link>
      <nav aria-label="Main" className="hidden items-stretch gap-6 self-stretch sm:flex">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              cx(
                'relative flex items-center text-sm font-medium transition-colors duration-150',
                isActive
                  ? 'text-header-ink after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-header-ink'
                  : 'text-header-muted after:absolute after:inset-x-0 after:bottom-2.5 after:h-px after:origin-left after:scale-x-0 after:bg-header-ink after:transition-transform after:duration-150 hover:text-header-ink hover:after:scale-x-100',
              )
            }
          >
            {item.label}
          </NavLink>
        ))}
      </nav>
      <span className="sm:hidden" aria-hidden />
      <div className="flex items-center gap-1 justify-self-end">
        <button
          type="button"
          onClick={openShortcuts}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
          className={cx(iconButton, 'max-sm:hidden')}
        >
          <Keyboard className="size-4" aria-hidden />
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme'}
          title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
          className={cx(iconButton, 'max-sm:size-11')}
        >
          {theme === 'dark' ? (
            <Sun className="size-4" aria-hidden />
          ) : (
            <Moon className="size-4" aria-hidden />
          )}
        </button>
        <div className="ml-2">
          <UserMenu />
        </div>
        <PhoneMenu />
      </div>
    </header>
  );
}

/** Under 640px: the destinations in a full-screen sheet below the bar, 56px rows. */
function PhoneMenu() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger
        className={cx(iconButton, 'ml-1 size-11 sm:hidden')}
        aria-label={open ? 'Close the menu' : 'Open the menu'}
      >
        {open ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Content
          className="fixed inset-x-0 top-11 bottom-0 z-50 bg-header px-4 pt-2 text-header-ink sm:hidden"
          aria-describedby={undefined}
        >
          <Dialog.Title className="sr-only">Menu</Dialog.Title>
          <nav aria-label="Main menu">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  cx(
                    'flex h-14 items-center border-b border-white/10 text-lg font-medium',
                    isActive ? 'text-header-ink' : 'text-header-muted',
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
