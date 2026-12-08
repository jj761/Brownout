import type { RunSummary, Scenario, SloResult } from '@brownout/shared';

/**
 * Evaluates the scenario's SLOs (and budget, when set) against a summary.
 * Missing data (e.g. no successful roots) fails the objective.
 */
export function evaluateSlos(
  scenario: Scenario,
  s: Omit<RunSummary, 'slo'>,
): { results: SloResult[]; pass: boolean } | undefined {
  const slos = scenario.slos;
  const results: SloResult[] = [];
  const atMost = (name: SloResult['name'], target: number, actual: number | null) =>
    results.push({ name, target, actual, pass: actual !== null && actual <= target });
  const atLeast = (name: SloResult['name'], target: number, actual: number | null) =>
    results.push({ name, target, actual, pass: actual !== null && actual >= target });

  if (slos?.p50Ms !== undefined) atMost('p50Ms', slos.p50Ms, s.latency.p50);
  if (slos?.p99Ms !== undefined) atMost('p99Ms', slos.p99Ms, s.latency.p99);
  if (slos?.maxErrorRate !== undefined) atMost('maxErrorRate', slos.maxErrorRate, s.errorRate);
  if (slos?.minSuccessRatio !== undefined) {
    atLeast('minSuccessRatio', slos.minSuccessRatio, s.successRatio);
  }
  if (scenario.budgetPerHour !== undefined) {
    atMost('budgetPerHour', scenario.budgetPerHour, s.costPerHour);
  }
  if (results.length === 0) return undefined;
  return { results, pass: results.every((r) => r.pass) };
}
