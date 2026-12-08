// REST DTOs. Responses are built by explicit mappers, never by serializing rows.
import type { ChallengeCheck, ChallengeRules } from './challenge';
import type { Design } from './design';
import type { Scenario } from './scenario';

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export interface UserDto {
  id: string;
  username: string;
  avatarUrl: string | null;
}

export interface DesignListItemDto {
  id: string;
  title: string;
  updatedAt: string;
}

export interface DesignDto {
  id: string;
  title: string;
  graph: Design;
  scenario: Scenario;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface SnapshotDto {
  slug: string;
  title: string;
  graph: Design;
  scenario: Scenario;
  seed: string;
  username: string;
  createdAt: string;
}

export interface ChallengeSummaryDto {
  slug: string;
  title: string;
  difficulty: 1 | 2 | 3 | 4;
  /** Present when logged in: whether I have a passing submission. */
  solved?: boolean;
}

export interface ChallengeDto extends ChallengeSummaryDto {
  descriptionMd: string;
  /** The scenario every submission is judged on (SLOs and budget included). */
  scenario: Scenario;
  rules: ChallengeRules;
  starterGraph: Design;
  /** My cheapest passing submission, when logged in. */
  myBest: { submissionId: string; costPerHour: number; finishedAt: string } | null;
}

export type SubmissionStatus = 'queued' | 'running' | 'passed' | 'failed' | 'error';

/** One hidden seed's outcome; the seed itself is masked as `hidden-1` … `hidden-5`. */
export interface SubmissionSeedResult {
  seed: string;
  pass: boolean;
  p50Ms: number | null;
  p99Ms: number | null;
  successRatio: number | null;
  errorRate: number | null;
  costPerHour: number;
  checks: ChallengeCheck[];
}

export interface SubmissionDto {
  id: string;
  challenge: { slug: string; title: string };
  username: string;
  status: SubmissionStatus;
  passed: boolean | null;
  costPerHour: number | null;
  results: SubmissionSeedResult[] | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  /** Only for the submitter: the share link of the submitted design. */
  snapshotSlug?: string;
}

export interface LeaderboardEntryDto {
  rank: number;
  username: string;
  avatarUrl: string | null;
  costPerHour: number;
  finishedAt: string;
  submissionId: string;
}
