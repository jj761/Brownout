// /play: copies the sandbox into a saved design and opens it.
import { useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { createDesign, keys, useMe } from '../../api/hooks';
import { editor } from '../../stores/editorStore';
import { openLogin } from '../auth/LoginDialog';
import { Button } from '../ui/ui';

export function SaveToAccountButton() {
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!me.data) {
      openLogin('Log in to save designs to your account.');
      return;
    }
    const st = editor();
    setBusy(true);
    try {
      const design = await createDesign({
        title: st.design.meta.title,
        graph: st.design,
        scenario: st.scenario,
      });
      await qc.invalidateQueries({ queryKey: keys.designs });
      toast.success('Saved to My designs');
      await navigate(`/designs/${design.id}`);
    } catch (e) {
      toast.error('Could not save to My designs', {
        description: `${e instanceof Error ? e.message : 'The server did not answer'}. Your design is still here; try again.`,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button onClick={() => void save()} disabled={busy} title="Save a copy to My designs">
      <Save className="size-4" aria-hidden /> Save
    </Button>
  );
}
