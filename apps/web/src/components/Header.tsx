import { Activity, Keyboard, Moon, Sun } from 'lucide-react';
import { Link, NavLink } from 'react-router';
import { useThemeStore } from '../stores/themeStore';
import { UserMenu } from './auth/UserMenu';
import { openShortcuts } from './ShortcutsDialog';

const navItems = [
  { to: '/play', label: 'Play' },
  { to: '/challenges', label: 'Challenges' },
  { to: '/designs', label: 'My designs' },
];

const iconButton =
  'rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100';

export function Header() {
  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggle);
  return (
    <header className="flex h-14 shrink-0 items-center gap-8 border-b border-zinc-800 bg-zinc-950/80 px-6 backdrop-blur">
      <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight">
        <Activity className="size-5 text-amber-400" aria-hidden />
        <span>Brownout</span>
      </Link>
      <nav aria-label="Main" className="flex items-center gap-1">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              `rounded-lg px-3 py-1.5 text-sm transition-colors ${
                isActive ? 'bg-zinc-800 text-zinc-50' : 'text-zinc-400 hover:text-zinc-100'
              }`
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
