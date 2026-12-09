// /designs: the logged-in user's saved designs (open, duplicate, delete).
import { defaultScenario, type DesignListItemDto } from '@brownout/shared';
import { useQueryClient } from '@tanstack/react-query';
import { CopyPlus, Plus, Trash2 } from 'lucide-react';
import { AlertDialog } from 'radix-ui';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { createDesign, deleteDesign, getDesign, keys, useDesigns, useMe } from '../api/hooks';
import { openLogin } from '../components/auth/LoginDialog';
import { Message } from '../components/ui/Message';
import { Empty, LoadError, Page } from '../components/ui/page';
import { PageSkeleton, Skeleton } from '../components/ui/Skeleton';
import { Button } from '../components/ui/ui';
import { emptyDesign } from '../stores/editorStore';

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function Designs() {
  const me = useMe();
  const loggedIn = me.data !== undefined && me.data !== null;
  const list = useDesigns(loggedIn);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [doomed, setDoomed] = useState<DesignListItemDto | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: keys.designs });

  const fail = (what: string) => (e: unknown) =>
    toast.error(what, {
      description:
        e instanceof Error ? `${e.message}. Try again in a moment.` : 'Try again in a moment.',
    });

  const create = async () => {
    try {
      const d = await createDesign({
        title: 'Untitled design',
        graph: emptyDesign(),
        scenario: defaultScenario(),
      });
      void refresh();
      await navigate(`/designs/${d.id}`);
    } catch (e) {
      fail('Could not create a design')(e);
    }
  };

  const duplicate = async (item: DesignListItemDto) => {
    try {
      const d = await getDesign(item.id);
      await createDesign({
        title: `${d.title.slice(0, 73)} (copy)`,
        graph: d.graph,
        scenario: d.scenario,
      });
      await refresh();
      toast.success(`Duplicated “${item.title}”`);
    } catch (e) {
      fail(`Could not duplicate “${item.title}”`)(e);
    }
  };

  const remove = async (item: DesignListItemDto) => {
    try {
      await deleteDesign(item.id);
      await refresh();
      toast.success(`Deleted “${item.title}”`);
    } catch (e) {
      fail(`Could not delete “${item.title}”`)(e);
    }
  };

  if (me.isPending) return <PageSkeleton label="Loading your designs" />;
  if (!loggedIn) {
    return (
      <Message title="Log in to see your designs">
        <p>
          Saved designs belong to your account. You can still build in{' '}
          <Link to="/play" className="text-link">
            Play
          </Link>{' '}
          without one.
        </p>
        <Button variant="primary" onClick={() => openLogin()}>
          Log in
        </Button>
      </Message>
    );
  }

  return (
    <Page
      title="My designs"
      lead="Designs you saved from Play or a challenge, newest first."
      actions={
        <Button variant="primary" onClick={() => void create()}>
          <Plus className="size-4" aria-hidden /> New design
        </Button>
      }
    >
      {list.isPending && (
        <div role="status" aria-label="Loading your designs" className="border-t border-line">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex h-10 items-center gap-6 border-b border-line px-3">
              <Skeleton className="h-3.5 w-56" />
              <Skeleton className="ml-auto h-3.5 w-32" />
            </div>
          ))}
        </div>
      )}
      {list.isError && (
        <LoadError what="Could not load your designs." onRetry={() => void refresh()} />
      )}
      {list.data?.length === 0 && (
        <Empty>
          No saved designs yet. Start a new one, or build in{' '}
          <Link to="/play" className="text-link">
            Play
          </Link>{' '}
          and press Save.
        </Empty>
      )}
      {list.data && list.data.length > 0 && (
        <table className="data-table" aria-label="Designs">
          <thead>
            <tr>
              <th scope="col">Design</th>
              <th scope="col" className="num">
                Updated
              </th>
              <th scope="col" className="w-56 num">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {list.data.map((d) => (
              <tr key={d.id}>
                <td className="max-w-0 truncate">
                  <Link to={`/designs/${d.id}`} className="row-link">
                    {d.title}
                  </Link>
                </td>
                <td className="num text-muted">{when.format(new Date(d.updatedAt))}</td>
                <td className="num">
                  <span className="inline-flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => void duplicate(d)}>
                      <CopyPlus className="size-3.5" aria-hidden /> Duplicate
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Delete ${d.title}`}
                      onClick={() => setDoomed(d)}
                    >
                      <Trash2 className="size-3.5" aria-hidden /> Delete
                    </Button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <AlertDialog.Root
        open={doomed !== null}
        onOpenChange={(o) => (o ? undefined : setDoomed(null))}
      >
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-50 bg-[rgb(11_12_14/0.45)]" />
          <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 w-96 -translate-x-1/2 -translate-y-1/2 rounded-lg border border-line-strong bg-raised p-5 shadow-float">
            <AlertDialog.Title className="text-base font-medium">
              Delete “{doomed?.title}”?
            </AlertDialog.Title>
            <AlertDialog.Description className="mt-1 text-sm text-muted">
              This cannot be undone. Share links made from it keep working.
            </AlertDialog.Description>
            <div className="mt-4 flex justify-end gap-2">
              <AlertDialog.Cancel asChild>
                <Button>Cancel</Button>
              </AlertDialog.Cancel>
              <AlertDialog.Action asChild>
                <Button variant="danger" onClick={() => doomed && void remove(doomed)}>
                  Delete
                </Button>
              </AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </Page>
  );
}
