import { Outlet, useLocation } from 'react-router';
import { Toaster } from 'sonner';
import { LoginDialog } from './components/auth/LoginDialog';
import { Header } from './components/Header';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { useThemeStore } from './stores/themeStore';

/**
 * Two shells. The tools fill the viewport under the bar and scroll inside their own panels.
 * The landing page scrolls the document, one section per screen, with the bar fixed over
 * the top; it renders its own <main> and closing footer.
 */
export function App() {
  const theme = useThemeStore((s) => s.theme);
  const landing = useLocation().pathname === '/';
  return (
    <div className={landing ? 'landing-shell' : 'flex h-full flex-col'}>
      <Header fixed={landing} />
      {landing ? (
        <Outlet />
      ) : (
        <main id="main" className="min-h-0 flex-1">
          <Outlet />
        </main>
      )}
      <LoginDialog />
      <ShortcutsDialog />
      <Toaster theme={theme} position="bottom-right" closeButton />
    </div>
  );
}
