// /designs/:id: the editor bound to a saved design. Explicit Save (and Ctrl/Cmd+S) with
// optimistic concurrency; a 409 offers "Reload" or "Save as copy".
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { isApiError } from '../api/client';
import { createDesign, getDesign, keys, updateDesign, useMe } from '../api/hooks';
import { openLogin } from '../components/auth/LoginDialog';
import { EditorShell } from '../components/editor/EditorShell';
import { Palette } from '../components/editor/Palette';
import { ShareButton } from '../components/designs/ShareButton';
import { Message } from '../components/ui/Message';
import { EditorSkeleton } from '../components/ui/Skeleton';
import { Button } from '../components/ui/ui';
import { editor, useEditorStore } from '../stores/editorStore';

type Load = 'loading' | 'ready' | 'missing' | 'failed';

export default function DesignEditorPage() {
  const { id = '' } = useParams();
  // A new id is a new document: remount everything, run included.
  return <DesignEditor key={id} id={id} />;
}

function DesignEditor({ id }: { id: string }) {
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const version = useRef(0);
  const dirty = useEditorStore((s) => s.dirty);
  const loggedIn = me.data !== undefined && me.data !== null;

  // Fetching loads the editor: on first open and on "Reload" after a conflict.
  const design = useQuery({
    queryKey: keys.design(id),
    queryFn: async () => {
      const d = await getDesign(id);
      version.current = d.version;
      editor().load({ design: d.graph, scenario: d.scenario });
      return d.id;
    },
    enabled: loggedIn,
    staleTime: Infinity,
    gcTime: 0,
  });
  const load: Load = design.isSuccess
    ? 'ready'
    : design.isError
      ? isApiError(design.error) && design.error.status === 404
        ? 'missing'
        : 'failed'
      : 'loading';
  const reload = () => void design.refetch();

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const save = useCallback(async () => {
    if (load !== 'ready' || saving) return;
    const st = editor();
    const revision = st.revision;
    setSaving(true);
    try {
      const d = await updateDesign(id, {
        title: st.design.meta.title,
        graph: st.design,
        scenario: st.scenario,
        version: version.current,
      });
      version.current = d.version;
      // Edits made while the request was in flight stay unsaved.
      if (editor().revision === revision) editor().markSaved();
      void qc.invalidateQueries({ queryKey: keys.designs });
      toast.success('Saved');
    } catch (e) {
      if (isApiError(e, 'VERSION_CONFLICT')) setConflict(true);
      else
        toast.error('Could not save the design', {
          description: `${e instanceof Error ? e.message : 'The server did not answer'}. Your changes are still here; try again.`,
        });
    } finally {
      setSaving(false);
    }
  }, [id, load, saving, qc]);

  const saveAsCopy = async () => {
    const st = editor();
    try {
      const copy = await createDesign({
        title: `${st.design.meta.title.slice(0, 73)} (copy)`,
        graph: st.design,
        scenario: st.scenario,
      });
      setConflict(false);
      void qc.invalidateQueries({ queryKey: keys.designs });
      toast.success('Saved as a copy');
      await navigate(`/designs/${copy.id}`);
    } catch (e) {
      toast.error('Could not save the design', {
        description: `${e instanceof Error ? e.message : 'The server did not answer'}. Your changes are still here; try again.`,
      });
    }
  };

  if (me.isPending) return <EditorSkeleton />;
  if (!loggedIn) {
    return (
      <Message title="Log in to open your designs">
        <Button variant="primary" onClick={() => openLogin()}>
          Log in
        </Button>
      </Message>
    );
  }
  if (load === 'missing') {
    return (
      <Message title="Design not found">
        It may have been deleted, or it belongs to someone else.{' '}
        <Link to="/designs" className="text-link">
          Back to My designs
        </Link>
      </Message>
    );
  }
  if (load === 'failed') {
    return (
      <Message title="Could not load the design">
        <Button onClick={reload}>Try again</Button>
      </Message>
    );
  }
  if (load === 'loading') return <EditorSkeleton />;

  return (
    <>
      <EditorShell
        left={<Palette />}
        onSave={() => void save()}
        actions={
          <>
            <Button
              variant={dirty ? 'primary' : 'secondary'}
              onClick={() => void save()}
              disabled={saving}
              title="Save (Ctrl+S)"
            >
              <Save className="size-4" aria-hidden /> {saving ? 'Saving…' : 'Save'}
            </Button>
            <span className="text-xs text-muted" data-testid="save-state">
              {dirty ? 'Unsaved changes' : 'Saved'}
            </span>
            <ShareButton designId={id} />
          </>
        }
      />
      <Dialog.Root open={conflict} onOpenChange={setConflict}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-[rgb(11_12_14/0.45)]" />
          <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[26rem] -translate-x-1/2 -translate-y-1/2 float p-6">
            <Dialog.Title className="text-base font-medium tracking-[-0.01em]">
              This design changed elsewhere
            </Dialog.Title>
            <Dialog.Description className="mt-1 text-sm text-muted">
              It was saved from another tab or device since you opened it. Reload it and lose your
              changes here, or keep your changes as a new copy.
            </Dialog.Description>
            <div className="mt-4 flex justify-end gap-2">
              <Button
                onClick={() => {
                  setConflict(false);
                  reload();
                }}
              >
                Reload
              </Button>
              <Button variant="primary" onClick={() => void saveAsCopy()}>
                Save as copy
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
