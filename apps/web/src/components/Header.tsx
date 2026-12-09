// The global bar: 44px on the deepest ground in both themes, the mark and name, the three
// destinations, and the shortcuts, theme and account controls.
import { Keyboard, Moon, Sun } from 'lucide-react';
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

export function Header() {
  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggle);
  return (
    <header className="flex h-11 shrink-0 items-center gap-8 bg-header px-4 text-header-ink">
      <Link
        to="/"
        className="flex items-center gap-2 text-base font-medium tracking-[-0.01em] text-header-ink"
      >
        <Mark />
        <span>Brownout</span>
      </Link>
      <nav aria-label="Main" className="flex items-stretch gap-6 self-stretch">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              cx(
                'relative flex items-center text-sm font-medium transition-colors duration-150',
                isActive
                  ? 'text-header-ink after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-header-ink'
                  : 'text-header-muted hover:text-header-ink',
              )
            }
          >
            {item.label}
          </NavLink>
        ))}
      </nav>
      <div className="ml-auto flex items-center gap-1">
        <button
          type="button"
          onClick={openShortcuts}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
          className={iconButton}
        >
          <Keyboard className="size-4" aria-hidden />
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme'}
          title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
          className={iconButton}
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
      </div>
    </header>
  );
}
