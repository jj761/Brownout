import { Outlet } from 'react-router';
import { Toaster } from 'sonner';
import { LoginDialog } from './components/auth/LoginDialog';
import { Header } from './components/Header';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { useThemeStore } from './stores/themeStore';

export function App() {
  const theme = useThemeStore((s) => s.theme);
  return (
    <div className="flex h-full flex-col">
      <Header />
      <main className="min-h-0 flex-1">
        <Outlet />
      </main>
      <LoginDialog />
      <ShortcutsDialog />
      <Toaster theme={theme} position="bottom-right" richColors closeButton />
    </div>
  );
}
