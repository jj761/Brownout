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

  const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : 'Something went wrong');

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
      fail(e);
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
      toast.success('Duplicated');
    } catch (e) {
      fail(e);
    }
  };

  const remove = async (item: DesignListItemDto) => {
    try {
      await deleteDesign(item.id);
      await refresh();
      toast.success(`Deleted “${item.title}”`);
    } catch (e) {
      fail(e);
    }
  };

  if (me.isPending) return <PageSkeleton />;
  if (!loggedIn) {
    return (
      <Message title="Log in to see your designs">
        <Button variant="primary" onClick={() => openLogin()}>
          Log in
        </Button>
      </Message>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-xl font-semibold">My designs</h1>
        <Button variant="primary" onClick={() => void create()}>
          <Plus className="size-4" aria-hidden /> New design
        </Button>
      </div>
      {list.isPending && (
        <div className="space-y-2" role="status" aria-label="Loading">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-14 rounded-lg" />
          ))}
        </div>
      )}
      {list.isError && (
        <p className="text-sm text-red-400">
          Could not load your designs.{' '}
          <button type="button" className="underline" onClick={() => void refresh()}>
            Retry
          </button>
        </p>
      )}
      {list.data?.length === 0 && (
        <p className="rounded-xl border border-dashed border-zinc-800 p-8 text-center text-sm text-zinc-400">
          No saved designs yet. Start a new one, or build in{' '}
          <Link to="/play" className="text-amber-400 hover:underline">
            Play
          </Link>{' '}
          and press Save.
        </p>
      )}
      {list.data && list.data.length > 0 && (
        <ul
          className="divide-y divide-zinc-800 rounded-xl border border-zinc-800"
          aria-label="Designs"
        >
          {list.data.map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <Link
                  to={`/designs/${d.id}`}
                  className="block truncate font-medium text-zinc-100 hover:text-amber-300"
                >
                  {d.title}
                </Link>
                <span className="text-xs text-zinc-500">
                  Updated {when.format(new Date(d.updatedAt))}
                </span>
              </div>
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
            </li>
          ))}
        </ul>
      )}
      <AlertDialog.Root
        open={doomed !== null}
        onOpenChange={(o) => (o ? undefined : setDoomed(null))}
      >
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
          <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 w-96 -translate-x-1/2 -translate-y-1/2 rounded-xl border border-zinc-700 bg-zinc-900 p-5 shadow-2xl">
            <AlertDialog.Title className="text-base font-semibold">
              Delete “{doomed?.title}”?
            </AlertDialog.Title>
            <AlertDialog.Description className="mt-1 text-sm text-zinc-400">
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
    </div>
  );
}
