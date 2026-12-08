// Database schema. M4 tables: accounts, sessions, designs and snapshots.
// Challenges and submissions arrive in M5.
import type { Design, Scenario } from '@brownout/shared';
import { bigint, index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const createdAt = () =>
  timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow();

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  githubId: bigint('github_id', { mode: 'number' }).unique(),
  username: text('username').notNull().unique(),
  avatarUrl: text('avatar_url'),
  createdAt: createdAt(),
});

export const sessions = pgTable(
  'sessions',
  {
    /** sha256 hex of the session token; the token itself is never stored. */
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

export const designs = pgTable(
  'designs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    graph: jsonb('graph').$type<Design>().notNull(),
    scenario: jsonb('scenario').$type<Scenario>().notNull(),
    schemaVersion: integer('schema_version').notNull().default(1),
    /** Optimistic concurrency: every update must name the version it read. */
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [index('designs_owner_updated_idx').on(t.ownerId, t.updatedAt.desc())],
);

export const designSnapshots = pgTable(
  'design_snapshots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull().unique(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    designId: uuid('design_id').references(() => designs.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    graph: jsonb('graph').$type<Design>().notNull(),
    /** Includes live-injected faults, converted to scheduled faults (amendment A3). */
    scenario: jsonb('scenario').$type<Scenario>().notNull(),
    seed: text('seed').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('snapshots_owner_idx').on(t.ownerId)],
);

export type UserRow = typeof users.$inferSelect;
export type DesignRow = typeof designs.$inferSelect;
export type SnapshotRow = typeof designSnapshots.$inferSelect;

/** Tables in dependency order, for test truncation. */
export const ALL_TABLES = ['design_snapshots', 'designs', 'sessions', 'users'] as const;
