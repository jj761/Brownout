// Window statistics for the demo scenario tests.
import type { Preset, PresetVariant } from '@brownout/shared';
import type { SimInput } from '../../src/index';
import { fullRun, type FullRun, type RootRecord } from '../helpers';

export const SCENARIO_SEEDS = ['s1', 's2', 's3', 's4', 's5'];

export function runVariant(v: PresetVariant, seed: string): FullRun {
  const input: SimInput = { design: v.design, scenario: v.scenario, seed };
  return fullRun(input);
}

export function runBoth(p: Preset, seed: string): { broken: FullRun; fixed: FullRun } {
  return { broken: runVariant(p, seed), fixed: runVariant(p.fixed, seed) };
}

/** Runs once on first use (shared by the tests of one seed). */
export function lazy<T>(f: () => T): () => T {
  let v: T | undefined;
  return () => (v ??= f());
}

/** Pearson correlation. */
export function correlation(xs: number[], ys: number[]): number {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) ** 2;
    syy += (ys[i]! - my) ** 2;
  }
  return sxy / Math.sqrt(sxx * syy);
}

/** Roots sent in [fromMs, toMs). */
export function sentIn(roots: RootRecord[], fromMs: number, toMs: number): RootRecord[] {
  return roots.filter((r) => r.sentAt >= fromMs && r.sentAt < toMs);
}

/** Exact quantile of successful roots' latency. */
export function okQuantile(roots: RootRecord[], q: number): number {
  const xs = roots
    .filter((r) => r.status === 'OK')
    .map((r) => r.latency)
    .sort((a, b) => a - b);
  if (xs.length === 0) return NaN;
  return xs[Math.min(xs.length - 1, Math.floor(q * xs.length))]!;
}

export function successRatio(roots: RootRecord[]): number {
  return roots.length === 0 ? NaN : roots.filter((r) => r.status === 'OK').length / roots.length;
}

/** Sums 100 ms frames into 1 s buckets. */
export function perSecond(series: number[], frameMs = 100): number[] {
  const k = Math.round(1000 / frameMs);
  const out: number[] = [];
  for (let i = 0; i < series.length; i += k) {
    out.push(series.slice(i, i + k).reduce((a, b) => a + b, 0));
  }
  return out;
}

/** Mean of a frame series over [fromMs, toMs). */
export function meanOver(series: number[], fromMs: number, toMs: number, frameMs = 100): number {
  const xs = series.slice(Math.floor(fromMs / frameMs), Math.floor(toMs / frameMs));
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}
