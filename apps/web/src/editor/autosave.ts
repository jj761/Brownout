// Sandbox autosave in localStorage. Loads are schema-validated; anything
// missing or corrupt falls back to the default demo.
import {
  designSchema,
  getPreset,
  scenarioSchema,
  type Design,
  type Scenario,
} from '@brownout/shared';

export const SANDBOX_KEY = 'brownout:sandbox:v1';
export const DEFAULT_PRESET = 'hockey-stick';

export interface Sandbox {
  design: Design;
  scenario: Scenario;
  seed: string;
  presetId: string | null;
  variant: 'broken' | 'fixed';
}

export function defaultSandbox(): Sandbox {
  const p = getPreset(DEFAULT_PRESET)!;
  return {
    design: p.design,
    scenario: p.scenario,
    seed: p.seed,
    presetId: p.id,
    variant: 'broken',
  };
}

export function loadSandbox(storage: Pick<Storage, 'getItem'> = localStorage): Sandbox {
  try {
    const raw = storage.getItem(SANDBOX_KEY);
    if (raw === null) return defaultSandbox();
    const v = JSON.parse(raw) as Partial<Sandbox>;
    const design = designSchema.safeParse(v.design);
    const scenario = scenarioSchema.safeParse(v.scenario);
    if (!design.success || !scenario.success || typeof v.seed !== 'string' || v.seed.length === 0) {
      return defaultSandbox();
    }
    return {
      design: design.data,
      scenario: scenario.data,
      seed: v.seed.slice(0, 40),
      presetId: typeof v.presetId === 'string' && getPreset(v.presetId) ? v.presetId : null,
      variant: v.variant === 'fixed' ? 'fixed' : 'broken',
    };
  } catch {
    return defaultSandbox();
  }
}

export function saveSandbox(s: Sandbox, storage: Pick<Storage, 'setItem'> = localStorage): void {
  try {
    storage.setItem(SANDBOX_KEY, JSON.stringify(s));
  } catch {
    // Quota or privacy mode: autosave is best-effort.
  }
}
