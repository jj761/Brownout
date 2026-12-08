// Reference benchmark: 30,000 rps for 20 s through
// client → LB → service → cache → DB, frames on, tracing off. Run with `pnpm bench`.
// One warm-up run lets the JIT settle; the median of five measured runs is reported.
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import { runToCompletion } from '../src/index';
import { referenceInput } from './reference';

const RPS = 30_000;
const DURATION_MS = 20_000;
const RUNS = 5;

interface Result {
  events: number;
  wallMs: number;
}

function run(seed: string, durationMs: number): Result {
  const input = { ...referenceInput(RPS, durationMs, 2000, seed), options: {} };
  const t0 = performance.now();
  const s = runToCompletion(input);
  const wallMs = performance.now() - t0;
  if (s.roots.failed > s.roots.sent * 0.001)
    throw new Error(`unexpected failures: ${s.roots.failed}`);
  return { events: s.eventsProcessed, wallMs };
}

run('warmup', 4000);
const results: Result[] = [];
for (let i = 1; i <= RUNS; i++) {
  const r = run(`bench-${i}`, DURATION_MS);
  results.push(r);
  console.log(
    `run ${i}: ${(r.events / 1e6).toFixed(2)}M events in ${(r.wallMs / 1000).toFixed(2)} s` +
      ` → ${(r.events / r.wallMs / 1000).toFixed(2)}M events/s`,
  );
}
results.sort((a, b) => a.events / a.wallMs - b.events / b.wallMs);
const med = results[Math.floor(RUNS / 2)]!;
const rate = med.events / med.wallMs / 1000;
console.log('');
console.log(`Reference benchmark: ${RPS.toLocaleString('en-US')} rps × ${DURATION_MS / 1000} s`);
console.log(`  events/s (median of ${RUNS}): ${rate.toFixed(2)}M`);
console.log(`  wall time:                  ${(med.wallMs / 1000).toFixed(2)} s`);
console.log(`  sim speed:                  ${(DURATION_MS / med.wallMs).toFixed(1)}× real time`);
console.log(`  events per run:             ${(med.events / 1e6).toFixed(2)}M`);
console.log(`  peak RSS:                   ${(process.memoryUsage().rss / 2 ** 20).toFixed(0)} MB`);
console.log(`  hardware:                   ${cpus()[0]?.model.trim()}, Node ${process.version}`);
console.log(`  target ≥ 3.00M events/s:    ${rate >= 3 ? 'met' : 'MISSED'}`);
