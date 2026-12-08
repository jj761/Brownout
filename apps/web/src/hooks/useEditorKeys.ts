// Editor keyboard shortcuts: Space play/pause, Delete removes the
// selection, Ctrl/Cmd+Z / Y undo and redo, Ctrl/Cmd+S save.
import { useEffect } from 'react';
import { playOrExplain } from '../components/editor/TopBar';
import type { SimController } from '../sim/SimController';
import { editor } from '../stores/editorStore';
import { useRunStore } from '../stores/runStore';

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function useEditorKeys(ctrl: SimController, onSave?: () => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 's') {
        e.preventDefault();
        onSave?.();
        return;
      }
      if (typing(e.target)) return;
      if (e.target instanceof HTMLElement && e.target.closest('[role="menu"],[role="dialog"]'))
        return;
      const readOnly = editor().readOnly;
      if (mod && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        if (!readOnly) editor().undo();
      } else if (mod && (key === 'y' || (key === 'z' && e.shiftKey))) {
        e.preventDefault();
        if (!readOnly) editor().redo();
      } else if (key === 'delete' || key === 'backspace') {
        if (!readOnly && editor().selection !== null) {
          e.preventDefault();
          editor().removeSelection();
        }
      } else if (key === ' ' && !mod) {
        if (e.target instanceof HTMLButtonElement) return; // Space activates the focused button
        e.preventDefault();
        if (useRunStore.getState().status === 'playing') ctrl.pause();
        else playOrExplain(ctrl);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ctrl, onSave]);
}
