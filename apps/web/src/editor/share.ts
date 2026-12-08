// Turns a live run's injected faults into scheduled faults, so a share link replays the
// run exactly (amendment A3: a fault applied live at t is equivalent to one scheduled at t).
import type { Scenario, ScheduledFault } from '@brownout/shared';
import type { InjectedFault } from '../stores/runStore';

export function scenarioWithInjected(scenario: Scenario, injected: InjectedFault[]): Scenario {
  if (injected.length === 0) return scenario;
  const live: ScheduledFault[] = [];
  for (const f of injected) {
    if (f.clearedAtMs === null) {
      live.push({ atMs: f.atMs, fault: f.fault });
    } else if (f.clearedAtMs > f.atMs) {
      live.push({ atMs: f.atMs, durationMs: f.clearedAtMs - f.atMs, fault: f.fault });
    }
    // Cleared at the instant it was applied: it never affected the run.
  }
  return { ...scenario, faults: [...scenario.faults, ...live] };
}
