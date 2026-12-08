import { defaultScenario, type Fault } from '@brownout/shared';
import { describe, expect, it } from 'vitest';
import { scenarioWithInjected } from '../src/editor/share';

const crash: Fault = { kind: 'crash', nodeId: 'api', replica: 'all' };

describe('scenarioWithInjected', () => {
  it('returns the scenario unchanged without injected faults', () => {
    const s = defaultScenario();
    expect(scenarioWithInjected(s, [])).toBe(s);
  });

  it('appends live faults as scheduled faults at their authoritative times', () => {
    const s = {
      ...defaultScenario(),
      faults: [{ atMs: 1000, fault: { kind: 'zoneOutage', zone: 1 } as Fault }],
    };
    const out = scenarioWithInjected(s, [
      { faultId: 1, fault: crash, atMs: 2500.5, clearedAtMs: 4000 },
      { faultId: 2, fault: crash, atMs: 5000, clearedAtMs: null },
      { faultId: 3, fault: crash, atMs: 6000, clearedAtMs: 6000 },
    ]);
    expect(out.faults).toEqual([
      s.faults[0],
      { atMs: 2500.5, durationMs: 1499.5, fault: crash },
      { atMs: 5000, fault: crash },
    ]);
    expect(s.faults).toHaveLength(1);
  });
});
