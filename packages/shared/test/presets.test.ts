import { describe, expect, it } from 'vitest';
import {
  PRESET_IDS,
  designSchema,
  getPreset,
  listPresets,
  scenarioSchema,
  validateDesign,
} from '../src/index';

describe('presets', () => {
  const presets = listPresets();

  it('lists every id once, in order', () => {
    expect(presets.map((p) => p.id)).toEqual([...PRESET_IDS]);
    expect(getPreset('retry-storm')!.title).toBe('Retry Storm');
    expect(getPreset('nope')).toBeUndefined();
  });

  it.each(presets.map((p) => [p.id, p] as const))('%s parses and has no errors', (_, p) => {
    expect(designSchema.safeParse(p.design).success).toBe(true);
    expect(scenarioSchema.safeParse(p.scenario).success).toBe(true);
    expect(validateDesign(p.design, p.scenario).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it.each(presets.map((p) => [p.id, p.fixed] as const))(
    '%s (fixed) parses with no errors or warnings',
    (_, v) => {
      expect(designSchema.safeParse(v.design).success).toBe(true);
      expect(scenarioSchema.safeParse(v.scenario).success).toBe(true);
      expect(validateDesign(v.design, v.scenario)).toEqual([]);
    },
  );

  it('the retry storm design carries the editor warning it demonstrates', () => {
    const p = getPreset('retry-storm')!;
    expect(validateDesign(p.design, p.scenario).map((i) => i.code)).toEqual(['RETRY_STORM_RISK']);
  });

  it('every preset explains what to watch and how the fix works', () => {
    for (const p of presets) {
      expect(p.summary.length).toBeGreaterThan(20);
      expect(p.explanation.watch.length).toBeGreaterThan(100);
      expect(p.explanation.fix.length).toBeGreaterThan(100);
      expect(p.seed.length).toBeGreaterThan(0);
    }
  });

  it('returns fresh objects each time', () => {
    const a = getPreset('hockey-stick')!;
    a.design.nodes.pop();
    expect(getPreset('hockey-stick')!.design.nodes.length).toBe(3);
  });
});
