// REST DTOs. Completed in M4/M5; responses are built by explicit mappers.
import type { Design, NodeType } from './design';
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
  solved?: boolean;
}

export interface ChallengeDto extends ChallengeSummaryDto {
  descriptionMd: string;
  scenario: Scenario;
  allowedComponents: NodeType[];
  starterGraph: Design;
}

export type SubmissionStatus = 'queued' | 'running' | 'passed' | 'failed' | 'error';

export interface LeaderboardEntryDto {
  rank: number;
  username: string;
  avatarUrl: string | null;
  costPerHour: number;
  finishedAt: string;
  submissionId: string;
}
