import type { Design } from '../design';
import type { Scenario } from '../scenario';

export interface PresetVariant {
  design: Design;
  scenario: Scenario;
}

/** A built-in demo: a failure mode, what to watch, and a fixed variant. */
export interface Preset extends PresetVariant {
  id: string;
  title: string;
  /** One line for the sidebar. */
  summary: string;
  seed: string;
  explanation: {
    /** What happens and where to look while it plays. */
    watch: string;
    /** What the fixed variant changes and why it helps. */
    fix: string;
  };
  fixed: PresetVariant;
}
