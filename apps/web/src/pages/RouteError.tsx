// Shown when a page fails to render or its code fails to load (for example after a deploy
// replaced the chunk the browser asked for).
import { useRouteError } from 'react-router';
import { Header } from '../components/Header';
import { Message } from '../components/ui/Message';
import { Button } from '../components/ui/ui';

function isChunkError(e: unknown): boolean {
  return (
    e instanceof Error &&
    /dynamically imported module|Importing a module script failed|error loading dynamically/i.test(
      e.message,
    )
  );
}

export function RouteError() {
  const error = useRouteError();
  const chunk = isChunkError(error);
  return (
    <div className="flex h-full flex-col">
      <Header />
      <main className="min-h-0 flex-1">
        <Message title={chunk ? 'Brownout was updated' : 'Something went wrong'}>
          <p>
            {chunk
              ? 'A newer version is available. Reload to continue.'
              : 'This page hit an unexpected error. Reloading usually fixes it.'}
          </p>
          <Button variant="primary" onClick={() => window.location.reload()}>
            Reload
          </Button>
        </Message>
      </main>
    </div>
  );
}
