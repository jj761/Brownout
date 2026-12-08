// Row → DTO mappers. Every response goes through one of these, never `res.json(row)`, so
// a new column can never leak by accident.
import type { DesignDto, DesignListItemDto, SnapshotDto, UserDto } from '@brownout/shared';
import type { DesignRow, SnapshotRow, UserRow } from './db/schema';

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
