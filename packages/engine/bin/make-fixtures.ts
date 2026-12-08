// Regenerates the CLI fixtures: pnpm exec tsx bin/make-fixtures.ts (from packages/engine)
import { writeFileSync } from 'node:fs';
import { stationDesign, stationScenario } from '../test/theory/designs';

const spec = { rps: 800, workers: 1, serviceTime: { kind: 'exponential', meanMs: 1 } as const };
const dir = new URL('../fixtures/', import.meta.url);
const scenario = { ...stationScenario(spec), slos: { p99Ms: 30, maxErrorRate: 0.001 } };
writeFileSync(new URL('mm1.design.json', dir), JSON.stringify(stationDesign(spec), null, 2) + '\n');
writeFileSync(new URL('mm1.scenario.json', dir), JSON.stringify(scenario, null, 2) + '\n');
