// Result of the debounced live validation of the design being edited.
import type { Issue } from '@brownout/shared';
import { create } from 'zustand';

export interface ValidationState {
  issues: Issue[];
  errors: number;
  warnings: number;
  /** Worst severity per node / edge id. */
  nodes: Record<string, 'error' | 'warning'>;
  edges: Record<string, 'error' | 'warning'>;
}

export function summarize(issues: Issue[]): ValidationState {
  const nodes: Record<string, 'error' | 'warning'> = {};
  const edges: Record<string, 'error' | 'warning'> = {};
  let errors = 0;
  for (const i of issues) {
    if (i.severity === 'error') errors++;
    for (const [id, map] of [
      [i.nodeId, nodes],
      [i.edgeId, edges],
    ] as const) {
      if (id !== undefined && map[id] !== 'error') map[id] = i.severity;
    }
  }
  return { issues, errors, warnings: issues.length - errors, nodes, edges };
}

export const useValidationStore = create<ValidationState>(() => summarize([]));
