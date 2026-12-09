// /s/:slug: a shared snapshot. Read-only editor with live run controls, so anyone can
// replay the exact run; "Fork" copies it into the viewer's designs.
import type { SnapshotDto } from '@brownout/shared';
import { useQueryClient } from '@tanstack/react-query';
import { GitFork } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { isApiError } from '../api/client';
import { forkSnapshot, getSnapshot, keys, useMe } from '../api/hooks';
import { openLogin } from '../components/auth/LoginDialog';
import { EditorShell } from '../components/editor/EditorShell';
import { Message } from '../components/ui/Message';
import { EditorSkeleton } from '../components/ui/Skeleton';
import { Button } from '../components/ui/ui';
import { editor } from '../stores/editorStore';

type Load =
  | { kind: 'loading' }
  | { kind: 'ready'; snap: SnapshotDto }
  | { kind: 'missing' }
  | { kind: 'failed' };

export default function SharePage() {
  const { slug = '' } = useParams();
  return <Share key={slug} slug={slug} />;
}

function Share({ slug }: { slug: string }) {
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [forking, setForking] = useState(false);

  useEffect(() => {
    let live = true;
    getSnapshot(slug).then(
      (snap) => {
        if (!live) return;
        editor().load(
          { design: snap.graph, scenario: snap.scenario },
          { seed: snap.seed, readOnly: true },
        );
        setLoad({ kind: 'ready', snap });
      },
      (e: unknown) => {
        if (live)
          setLoad(isApiError(e) && e.status === 404 ? { kind: 'missing' } : { kind: 'failed' });
      },
    );
    return () => {
      live = false;
    };
  }, [slug]);

  const fork = async () => {
    if (!me.data) {
      openLogin('Log in to fork this design into your own.');
      return;
    }
    setForking(true);
    try {
      const id = await forkSnapshot(slug);
      void qc.invalidateQueries({ queryKey: keys.designs });
      toast.success('Forked into My designs');
      await navigate(`/designs/${id}`);
    } catch (e) {
      toast.error('Could not fork the design', {
        description: `${e instanceof Error ? e.message : 'The server did not answer'}. Try again in a moment.`,
      });
    } finally {
      setForking(false);
    }
  };

  if (load.kind === 'missing') {
    return (
      <Message title="This share link does not exist">
        <p>Check that the whole link was copied. Share links do not expire.</p>
        <Link to="/play" className="text-link">
          Open the sandbox
        </Link>
      </Message>
    );
  }
  if (load.kind === 'failed') {
    return (
      <Message title="Could not load the shared design">
        <p>The server did not answer. Check your connection, then try again.</p>
        <Button onClick={() => window.location.reload()}>Try again</Button>
      </Message>
    );
  }
  if (load.kind === 'loading') return <EditorSkeleton />;

  return (
    <EditorShell
      compact
      actions={
        <>
          <span className="text-xs text-muted" data-testid="shared-by">
            Shared by {load.snap.username} · read-only · seed {load.snap.seed}
          </span>
          <Button variant="primary" onClick={() => void fork()} disabled={forking}>
            <GitFork className="size-4" aria-hidden /> Fork
          </Button>
        </>
      }
    />
  );
}
