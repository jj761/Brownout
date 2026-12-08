// Queueing-theory validation cases, shared by theory.test.ts and bin/validate.ts.
import type { RunSummary, ServiceConfig } from '@brownout/shared';
import { runToCompletion, type SimInput } from '../../src/index';
import { referenceDesign, referenceInput } from '../../bench/reference';
import { stationDesign, stationScenario, type StationSpec } from './designs';
import { erlangC, md1W, mm1W, mm1kBlocking, mmcW } from './formulas';

export const SEEDS = ['theory-1', 'theory-2', 'theory-3', 'theory-4', 'theory-5'];
/** Student t, 4 degrees of freedom, two-sided 95%. */
const T4_95 = 2.776;

export interface TheoryCheck {
  id: string;
  label: string;
  formula: string;
  unit: string;
  /** Allowed relative error of the 5-seed mean. */
  tolerance: number;
  theory: (s: RunSummary) => number;
  measure: (s: RunSummary) => number;
}

export interface TheoryCase {
  id: string;
  title: string;
  /** A single station (client → service), or else a whole design per seed. */
  spec?: StationSpec;
  input?: (seed: string) => SimInput;
  checks: TheoryCheck[];
}

const node = (s: RunSummary, id: string) => s.nodes.find((n) => n.id === id)!;
const station = (s: RunSummary) => node(s, 'svc');
const meanW = (s: RunSummary) => s.latency.mean!;
const exp1 = { kind: 'exponential', meanMs: 1 } as const;

/**
 * L = λW at one node. λ counts accepted calls only: a rejected call never enters the
 * system, so it adds nothing to L and has no time in system.
 */
function littleAt(id: string, label = "Little's Law L = λW"): TheoryCheck {
  return {
    id: `little-${id}`,
    label,
    formula: 'L = λ·W (λ, W measured)',
    unit: 'calls',
    tolerance: 0.02,
    theory: (s) => {
      const n = node(s, id);
      return n.arrivalRatePerMs * (1 - (n.rejectRatio ?? 0)) * n.meanLatencyMs!;
    },
    measure: (s) => node(s, id).avgInSystem,
  };
}
const littlesLaw = littleAt('svc');

/** The benchmark design at 38,000 rps: the service tier runs at ρ ≈ 0.6. */
const REF_RPS = 38_000;
const refApi = referenceDesign().nodes.find((n) => n.id === 'api')!.config as ServiceConfig;
const refApiRho =
  ((REF_RPS / 1000) * (refApi.serviceTime.kind === 'lognormal' ? refApi.serviceTime.meanMs : NaN)) /
  (refApi.replicas * refApi.workers);

export const THEORY_CASES: TheoryCase[] = [
  {
    id: 'mm1-0.5',
    title: 'M/M/1, ρ = 0.5 (λ = 500/s, mean 1 ms)',
    spec: { rps: 500, workers: 1, serviceTime: exp1 },
    checks: [
      {
        id: 'W',
        label: 'Mean time in system W',
        formula: 'W = 1/(μ−λ)',
        unit: 'ms',
        tolerance: 0.02,
        theory: () => mm1W(0.5, 1),
        measure: meanW,
      },
    ],
  },
  {
    id: 'mm1-0.8',
    title: 'M/M/1, ρ = 0.8 (λ = 800/s, mean 1 ms)',
    spec: { rps: 800, workers: 1, serviceTime: exp1 },
    checks: [
      {
        id: 'W',
        label: 'Mean time in system W',
        formula: 'W = 1/(μ−λ)',
        unit: 'ms',
        tolerance: 0.03,
        theory: () => mm1W(0.8, 1),
        measure: meanW,
      },
      littlesLaw,
    ],
  },
  {
    id: 'mmc-4',
    title: 'M/M/c, c = 4, a = 3.2, ρ = 0.8 (λ = 3200/s, mean 1 ms)',
    spec: { rps: 3200, workers: 4, serviceTime: exp1 },
    checks: [
      {
        id: 'Pwait',
        label: 'Probability of waiting (Erlang C)',
        formula: 'C(c, a)',
        unit: '',
        tolerance: 0.03,
        theory: () => erlangC(4, 3.2),
        measure: (s) => station(s).waitProbability!,
      },
      {
        id: 'W',
        label: 'Mean time in system W',
        formula: 'W = C/(cμ−λ) + 1/μ',
        unit: 'ms',
        tolerance: 0.03,
        theory: () => mmcW(4, 3.2, 1),
        measure: meanW,
      },
      littlesLaw,
    ],
  },
  {
    id: 'mm1k-5',
    title: 'M/M/1/K, K = 5 (queue 4), ρ = 0.9 (λ = 900/s, mean 1 ms)',
    spec: { rps: 900, workers: 1, queueCapacity: 4, serviceTime: exp1 },
    checks: [
      {
        id: 'Pblock',
        label: 'Blocking probability',
        formula: 'P = (1−ρ)ρ^K / (1−ρ^(K+1))',
        unit: '',
        tolerance: 0.05,
        theory: () => mm1kBlocking(0.9, 5),
        measure: (s) => station(s).rejectRatio!,
      },
    ],
  },
  {
    id: 'md1',
    title: 'M/D/1, ρ = 0.7 (λ = 700/s, deterministic 1 ms)',
    spec: { rps: 700, workers: 1, serviceTime: { kind: 'deterministic', valueMs: 1 } },
    checks: [
      {
        id: 'W',
        label: 'Mean time in system W',
        formula: 'W = 1/μ + ρ/(2μ(1−ρ))',
        unit: 'ms',
        tolerance: 0.03,
        theory: () => md1W(0.7, 1),
        measure: meanW,
      },
    ],
  },
  {
    id: 'reference-0.6',
    title: `Benchmark design at ${REF_RPS.toLocaleString('en-US')} rps (service tier ρ ≈ 0.6)`,
    input: (seed) => referenceInput(REF_RPS, 10_000, 2000, seed),
    checks: [
      {
        id: 'rho-api',
        label: 'Service utilization',
        formula: 'ρ = λ·E[S] / (replicas·workers)',
        unit: '',
        tolerance: 0.02,
        theory: () => refApiRho,
        measure: (s) => node(s, 'api').avgUtilization,
      },
      ...(['lb', 'api', 'cache', 'db'] as const).map((id) => littleAt(id, `Little's Law at ${id}`)),
    ],
  },
];

export function runCase(c: TheoryCase, seeds: readonly string[] = SEEDS): RunSummary[] {
  if (c.input) return seeds.map((seed) => runToCompletion(c.input!(seed)));
  const spec = c.spec!;
  const design = stationDesign(spec);
  const scenario = stationScenario(spec);
  return seeds.map((seed) =>
    runToCompletion({ design, scenario, seed, options: { collectFrames: false } }),
  );
}

export interface CheckResult {
  theory: number;
  sim: number;
  ci95: number;
  relError: number;
  pass: boolean;
  perSeed: number[];
}

export function evaluateCheck(check: TheoryCheck, runs: readonly RunSummary[]): CheckResult {
  const perSeed = runs.map(check.measure);
  const n = perSeed.length;
  const sim = perSeed.reduce((a, b) => a + b, 0) / n;
  const theory = runs.map(check.theory).reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(perSeed.reduce((a, v) => a + (v - sim) ** 2, 0) / (n - 1));
  const relError = Math.abs(sim / theory - 1);
  return {
    theory,
    sim,
    ci95: (T4_95 * sd) / Math.sqrt(n),
    relError,
    pass: relError <= check.tolerance,
    perSeed,
  };
}
