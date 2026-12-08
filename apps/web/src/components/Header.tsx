import { Activity } from 'lucide-react';
import { Link, NavLink } from 'react-router';
import { UserMenu } from './auth/UserMenu';

const navItems = [
  { to: '/play', label: 'Play' },
  { to: '/challenges', label: 'Challenges' },
  { to: '/designs', label: 'My designs' },
];

export function Header() {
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
      <div className="ml-auto">
        <UserMenu />
      </div>
    </header>
  );
}
