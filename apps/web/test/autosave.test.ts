import { getPreset } from '@brownout/shared';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PRESET,
  defaultSandbox,
  loadSandbox,
  SANDBOX_KEY,
  saveSandbox,
} from '../src/editor/autosave';

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

describe('sandbox autosave', () => {
  it('falls back to the default demo when nothing is saved', () => {
    const s = loadSandbox(memory());
    expect(s.presetId).toBe(DEFAULT_PRESET);
    expect(s).toEqual(defaultSandbox());
  });

  it('falls back to the default demo on corrupt JSON or an invalid design', () => {
    expect(loadSandbox(memory({ [SANDBOX_KEY]: '{not json' })).presetId).toBe(DEFAULT_PRESET);
    const bad = { ...defaultSandbox(), design: { nodes: 'nope' } };
    expect(loadSandbox(memory({ [SANDBOX_KEY]: JSON.stringify(bad) })).presetId).toBe(
      DEFAULT_PRESET,
    );
    const noSeed = { ...defaultSandbox(), seed: '' };
    expect(loadSandbox(memory({ [SANDBOX_KEY]: JSON.stringify(noSeed) }))).toEqual(
      defaultSandbox(),
    );
  });

  it('round-trips a saved sandbox', () => {
    const store = memory();
    const p = getPreset('retry-storm')!;
    const saved = {
      design: p.fixed.design,
      scenario: p.fixed.scenario,
      seed: 'abc',
      presetId: p.id,
      variant: 'fixed' as const,
    };
    saveSandbox(saved, store);
    expect(loadSandbox(store)).toEqual(saved);
  });

  it('drops an unknown preset id but keeps the design', () => {
    const store = memory();
    saveSandbox({ ...defaultSandbox(), presetId: 'gone', seed: 'x' }, store);
    const s = loadSandbox(store);
    expect(s.presetId).toBeNull();
    expect(s.seed).toBe('x');
  });

  it('ignores storage errors when saving', () => {
    const failing = {
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(() => saveSandbox(defaultSandbox(), failing)).not.toThrow();
  });
});
