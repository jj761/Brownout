// /play: the sandbox editor with the demo library, autosaved to localStorage.
import type { Preset } from '@brownout/shared';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { EditorShell } from '../components/editor/EditorShell';
import { Palette } from '../components/editor/Palette';
import { SaveToAccountButton } from '../components/designs/SaveToAccountButton';
import { ShareButton } from '../components/designs/ShareButton';
import { ExplanationCard, presetById, PresetSidebar } from '../components/play/PresetSidebar';
import { loadSandbox, saveSandbox } from '../editor/autosave';
import { editor, useEditorStore } from '../stores/editorStore';

const AUTOSAVE_MS = 500;

export default function Play() {
  const [initial] = useState(loadSandbox);
  const [presetId, setPresetId] = useState<string | null>(initial.presetId);
  const [variant, setVariant] = useState<'broken' | 'fixed'>(initial.variant);
  const [showCard, setShowCard] = useState(initial.presetId !== null);
  const preset = presetById(presetId);

  useEffect(() => {
    editor().load({ design: initial.design, scenario: initial.scenario }, { seed: initial.seed });
  }, [initial]);

  // Debounced autosave of every change.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsub = useEditorStore.subscribe((s, prev) => {
      if (s.revision === prev.revision) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        const st = editor();
        saveSandbox({ design: st.design, scenario: st.scenario, seed: st.seed, presetId, variant });
      }, AUTOSAVE_MS);
    });
    return () => {
      clearTimeout(timer);
      unsub();
    };
  }, [presetId, variant]);

  const load = (p: Preset, v: 'broken' | 'fixed') => {
    const doc = v === 'fixed' ? p.fixed : p;
    editor().load({ design: doc.design, scenario: doc.scenario }, { seed: p.seed });
    setPresetId(p.id);
    setVariant(v);
    setShowCard(true);
  };

  return (
    <EditorShell
      onSave={() =>
        toast.success('Saved in this browser', {
          description: 'The sandbox autosaves as you edit.',
        })
      }
      actions={
        <>
          <SaveToAccountButton />
          <ShareButton />
        </>
      }
      left={
        <>
          <PresetSidebar
            active={presetId}
            onLoad={(p) => load(p, 'broken')}
            explanation={
              preset && showCard ? (
                <ExplanationCard
                  preset={preset}
                  variant={variant}
                  onSwitch={() => load(preset, variant === 'broken' ? 'fixed' : 'broken')}
                  onClose={() => setShowCard(false)}
                />
              ) : null
            }
          />
          <Palette />
        </>
      }
    />
  );
}
