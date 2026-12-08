// Row → DTO mappers. Every response goes through one of these, never `res.json(row)`, so
// a new column can never leak by accident.
import type {
  ChallengeDto,
  ChallengeSummaryDto,
  DesignDto,
  DesignListItemDto,
  SnapshotDto,
  SubmissionDto,
  UserDto,
} from '@brownout/shared';
import type { ChallengeRow, DesignRow, SnapshotRow, SubmissionRow, UserRow } from './db/schema';

export function toUserDto(u: UserRow): UserDto {
  return { id: u.id, username: u.username, avatarUrl: u.avatarUrl };
}

export function toDesignListItem(
  d: Pick<DesignRow, 'id' | 'title' | 'updatedAt'>,
): DesignListItemDto {
  return { id: d.id, title: d.title, updatedAt: d.updatedAt.toISOString() };
}

export function toDesignDto(d: DesignRow): DesignDto {
  return {
    id: d.id,
    title: d.title,
    graph: d.graph,
    scenario: d.scenario,
    version: d.version,
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  };
}

export function toSnapshotDto(s: SnapshotRow, username: string): SnapshotDto {
  return {
    slug: s.slug,
    title: s.title,
    graph: s.graph,
    scenario: s.scenario,
    seed: s.seed,
    username,
    createdAt: s.createdAt.toISOString(),
  };
}

export function toChallengeSummary(c: ChallengeRow, solved?: boolean): ChallengeSummaryDto {
  const dto: ChallengeSummaryDto = {
    slug: c.slug,
    title: c.title,
    difficulty: c.difficulty as ChallengeSummaryDto['difficulty'],
  };
  if (solved !== undefined) dto.solved = solved;
  return dto;
}

/** Never includes the reference design or the hidden seeds. */
export function toChallengeDto(
  c: ChallengeRow,
  mine: { solved?: boolean; myBest: ChallengeDto['myBest'] },
): ChallengeDto {
  return {
    ...toChallengeSummary(c, mine.solved),
    descriptionMd: c.descriptionMd,
    scenario: c.scenario,
    rules: c.rules,
    starterGraph: c.starterGraph,
    myBest: mine.myBest,
  };
}

export function toSubmissionDto(
  s: SubmissionRow,
  ctx: { challenge: Pick<ChallengeRow, 'slug' | 'title'>; username: string; snapshotSlug?: string },
): SubmissionDto {
  const dto: SubmissionDto = {
    id: s.id,
    challenge: { slug: ctx.challenge.slug, title: ctx.challenge.title },
    username: ctx.username,
    status: s.status,
    passed: s.passed,
    costPerHour: s.costPerHour,
    results: s.results,
    error: s.error,
    createdAt: s.createdAt.toISOString(),
    startedAt: s.startedAt?.toISOString() ?? null,
    finishedAt: s.finishedAt?.toISOString() ?? null,
  };
  if (ctx.snapshotSlug !== undefined) dto.snapshotSlug = ctx.snapshotSlug;
  return dto;
}
