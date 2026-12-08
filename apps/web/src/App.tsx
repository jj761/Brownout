import { Outlet } from 'react-router';
import { Toaster } from 'sonner';
import { LoginDialog } from './components/auth/LoginDialog';
import { Header } from './components/Header';

export function App() {
  return (
    <div className="flex h-full flex-col">
      <Header />
      <main className="min-h-0 flex-1">
        <Outlet />
      </main>
      <LoginDialog />
      <Toaster theme="dark" position="bottom-right" richColors closeButton />
    </div>
  );
}
