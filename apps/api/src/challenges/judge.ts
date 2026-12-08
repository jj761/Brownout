// Turns finished runs into a verdict. Used by the verification job and the solvability tests.
import {
  evaluateChallengeRun,
  type ChallengeRules,
  type RunSummary,
  type SubmissionSeedResult,
} from '@brownout/shared';

export function seedResult(
  label: string,
  summary: RunSummary,
  rules: Pick<ChallengeRules, 'requireDrainedQueues'>,
): SubmissionSeedResult {
  const { pass, checks } = evaluateChallengeRun(summary, rules);
  return {
    seed: label,
    pass,
    p50Ms: summary.latency.p50,
    p99Ms: summary.latency.p99,
    successRatio: summary.successRatio,
    errorRate: summary.errorRate,
    costPerHour: summary.costPerHour,
    checks,
  };
}

/** A submission passes only if every seed passes; its cost is the worst seed's cost. */
export function verdict(results: SubmissionSeedResult[]): { passed: boolean; costPerHour: number } {
  return {
    passed: results.length > 0 && results.every((r) => r.pass),
    costPerHour: Math.max(0, ...results.map((r) => r.costPerHour)),
  };
}
