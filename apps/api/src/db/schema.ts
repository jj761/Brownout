// Database schema: accounts, sessions, designs, snapshots, challenges and submissions.
import type { ChallengeRules, Design, Scenario, SubmissionSeedResult } from '@brownout/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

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

export const challenges = pgTable('challenges', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  difficulty: smallint('difficulty').notNull(),
  descriptionMd: text('description_md').notNull(),
  /** Includes the SLOs and the budget. */
  scenario: jsonb('scenario').$type<Scenario>().notNull(),
  /** Allowed components, locked physics, the locked client edge, queue draining. */
  rules: jsonb('rules').$type<ChallengeRules>().notNull(),
  starterGraph: jsonb('starter_graph').$type<Design>().notNull(),
  /** Never sent to clients. */
  referenceGraph: jsonb('reference_graph').$type<Design>().notNull(),
  /** Never sent to clients. */
  hiddenSeeds: text('hidden_seeds').array().notNull(),
  published: boolean('published').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: createdAt(),
});

export const SUBMISSION_STATUSES = ['queued', 'running', 'passed', 'failed', 'error'] as const;

export const submissions = pgTable(
  'submissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    challengeId: uuid('challenge_id')
      .notNull()
      .references(() => challenges.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    snapshotId: uuid('snapshot_id')
      .notNull()
      .references(() => designSnapshots.id, { onDelete: 'cascade' }),
    status: text('status', { enum: SUBMISSION_STATUSES }).notNull(),
    passed: boolean('passed'),
    /** Highest cost across the hidden seeds. */
    costPerHour: numeric('cost_per_hour', { precision: 10, scale: 4, mode: 'number' }),
    /** Per hidden seed, with the seed itself masked. */
    results: jsonb('results').$type<SubmissionSeedResult[]>(),
    error: text('error'),
    createdAt: createdAt(),
    startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }),
    finishedAt: timestamp('finished_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => [
    index('submissions_challenge_passed_cost_idx').on(t.challengeId, t.passed, t.costPerHour),
    index('submissions_user_created_idx').on(t.userId, t.createdAt.desc()),
    check(
      'submissions_status_check',
      sql`${t.status} in ('queued', 'running', 'passed', 'failed', 'error')`,
    ),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type DesignRow = typeof designs.$inferSelect;
export type SnapshotRow = typeof designSnapshots.$inferSelect;
export type ChallengeRow = typeof challenges.$inferSelect;
export type SubmissionRow = typeof submissions.$inferSelect;

/** Tables in dependency order, for test truncation. */
export const ALL_TABLES = [
  'submissions',
  'challenges',
  'design_snapshots',
  'designs',
  'sessions',
  'users',
] as const;
