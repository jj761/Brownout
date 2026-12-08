// brownout-sim: run a design + scenario (or a built-in demo) and print the summary.
//   pnpm sim --design design.json --scenario scenario.json --seed abc [--json] [--frames out.bin]
//   pnpm sim --preset retry-storm [--fixed] [--seed abc]
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  PRESET_IDS,
  designSchema,
  getPreset,
  scenarioSchema,
  validateDesign,
  type Design,
  type Scenario,
} from '@brownout/shared';
import type { z } from 'zod';
import { createSimulation } from '../src/index';
import { formatSummary } from './format';

const USAGE = `Usage:
  pnpm sim --design <design.json> --scenario <scenario.json> [--seed <seed>] [--json] [--frames <out.bin>]
  pnpm sim --preset <id> [--fixed] [--seed <seed>] [--json] [--frames <out.bin>]
Presets: ${PRESET_IDS.join(', ')}`;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function readJson<S extends z.ZodType>(path: string, schema: S, what: string): z.output<S> {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    fail(`Cannot read ${what} from ${path}: ${(err as Error).message}`);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    fail(`Invalid ${what} in ${path}:\n${issues}`);
  }
  return parsed.data;
}

const { values } = parseArgs({
  options: {
    design: { type: 'string' },
    scenario: { type: 'string' },
    preset: { type: 'string' },
    fixed: { type: 'boolean', default: false },
    seed: { type: 'string' },
    json: { type: 'boolean', default: false },
    frames: { type: 'string' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help) {
  console.log(USAGE);
  process.exit(0);
}
let design: Design;
let scenario: Scenario;
let seed = values.seed ?? 'seed';
if (values.preset !== undefined) {
  const preset = getPreset(values.preset);
  if (!preset)
    fail(`Unknown preset "${values.preset}".
${USAGE}`);
  const variant = values.fixed ? preset.fixed : preset;
  design = variant.design;
  scenario = variant.scenario;
  seed = values.seed ?? preset.seed;
  console.error(`${preset.title}${values.fixed ? ' (fixed)' : ''}, seed ${seed}`);
} else {
  if (!values.design || !values.scenario) fail(USAGE);
  design = readJson(values.design, designSchema, 'design');
  scenario = readJson(values.scenario, scenarioSchema, 'scenario');
}
const issues = validateDesign(design, scenario);
for (const i of issues) console.error(`${i.severity} ${i.code}: ${i.message}`);
if (issues.some((i) => i.severity === 'error')) process.exit(1);

const t0 = performance.now();
const sim = createSimulation({
  design,
  scenario,
  seed,
  options: { collectFrames: Boolean(values.frames) },
});
sim.advanceTo(scenario.durationMs);
const wallMs = performance.now() - t0;
const summary = sim.summary();

if (values.frames) {
  const f = sim.drainFrames();
  writeFileSync(
    values.frames,
    new Uint8Array(f.buffer.buffer, f.buffer.byteOffset, f.buffer.byteLength),
  );
  console.error(
    `Wrote ${f.count} frames × ${f.frameSize} float64 (little-endian) to ${values.frames}`,
  );
}
console.log(values.json ? JSON.stringify(summary, null, 2) : formatSummary(summary, wallMs));
