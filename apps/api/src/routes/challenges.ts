// /api/challenges: the catalog, one challenge's brief, submitting a design, and the
// leaderboard. Reference designs and hidden seeds never leave the server.
import {
  designSchema,
  newSlug,
  validateChallengeDesign,
  validateDesign,
  type LeaderboardEntryDto,
} from '@brownout/shared';
import { and, asc, count, eq, gt, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireUser } from '../auth/sessions';
import { PRACTICE_SEED } from '../challenges/seeds';
import type { Db } from '../db/client';
import { challenges, designSnapshots, submissions } from '../db/schema';
import { toChallengeDto, toChallengeSummary } from '../dto';
import { HttpError, notFound } from '../http/errors';
import { withTitle } from './designs';

const slugParam = z.string().regex(/^[a-z0-9-]{1,60}$/);
const submitBody = z.strictObject({ graph: designSchema });
const leaderboardQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export interface ChallengeRouterDeps {
  db: Db;
  /** Absent when this process cannot verify submissions. */
  enqueueVerification?: (submissionId: string) => Promise<void>;
  submissionsPerHour: number;
  now: () => Date;
}

export function challengesRouter(deps: ChallengeRouterDeps): Router {
  const { db } = deps;
  const router = Router();

  async function findChallenge(raw: unknown) {
    const slug = slugParam.safeParse(raw);
    if (!slug.success) throw notFound('Challenge not found');
    const [row] = await db
      .select()
      .from(challenges)
      .where(and(eq(challenges.slug, slug.data), eq(challenges.published, true)))
      .limit(1);
    if (row === undefined) throw notFound('Challenge not found');
    return row;
  }

  router.get('/', async (req, res) => {
    const rows = await db
      .select()
      .from(challenges)
      .where(eq(challenges.published, true))
      .orderBy(asc(challenges.sortOrder), asc(challenges.slug));
    let solved: Set<string> | null = null;
    if (req.user !== undefined) {
      const mine = await db
        .selectDistinct({ challengeId: submissions.challengeId })
        .from(submissions)
        .where(and(eq(submissions.userId, req.user.id), eq(submissions.passed, true)));
      solved = new Set(mine.map((m) => m.challengeId));
    }
    res.json({
      challenges: rows.map((c) => toChallengeSummary(c, solved?.has(c.id))),
    });
  });

  router.get('/:slug', async (req, res) => {
    const challenge = await findChallenge(req.params.slug);
    if (req.user === undefined) {
      res.json({ challenge: toChallengeDto(challenge, { myBest: null }) });
      return;
    }
    const [best] = await db
      .select({
        id: submissions.id,
        costPerHour: submissions.costPerHour,
        finishedAt: submissions.finishedAt,
      })
      .from(submissions)
      .where(
        and(
          eq(submissions.challengeId, challenge.id),
          eq(submissions.userId, req.user.id),
          eq(submissions.passed, true),
        ),
      )
      .orderBy(asc(submissions.costPerHour), asc(submissions.finishedAt))
      .limit(1);
    const myBest =
      best === undefined
        ? null
        : {
            submissionId: best.id,
            costPerHour: best.costPerHour ?? 0,
            finishedAt: (best.finishedAt ?? new Date(0)).toISOString(),
          };
    res.json({ challenge: toChallengeDto(challenge, { solved: best !== undefined, myBest }) });
  });

  router.post('/:slug/submissions', requireUser, async (req, res) => {
    const challenge = await findChallenge(req.params.slug);
    const user = currentUser(req);
    const { graph } = submitBody.parse(req.body);

    const issues = [
      ...validateDesign(graph, challenge.scenario).filter((i) => i.severity === 'error'),
      ...validateChallengeDesign(graph, challenge.rules),
    ];
    if (issues.length > 0) {
      throw new HttpError(400, 'DESIGN_INVALID', 'The design breaks the challenge rules.', {
        issues,
      });
    }
    if (deps.enqueueVerification === undefined) {
      throw new HttpError(503, 'VERIFICATION_UNAVAILABLE', 'Verification is not running.');
    }

    const hourAgo = new Date(deps.now().getTime() - 3600_000);
    const [recent] = await db
      .select({ n: count() })
      .from(submissions)
      .where(and(eq(submissions.userId, user.id), gt(submissions.createdAt, hourAgo)));
    if ((recent?.n ?? 0) >= deps.submissionsPerHour) {
      throw new HttpError(
        429,
        'SUBMISSION_LIMIT',
        `You can submit ${deps.submissionsPerHour} designs per hour. Try again later.`,
      );
    }

    // The submitted design is kept as a snapshot: the submitter can share or fork it, and
    // replaying it uses the practice seed, never a hidden one.
    // A slug collision (62^10 space) would just fail this request; the user can resubmit.
    const submissionId = await db.transaction(async (tx) => {
      const [snap] = await tx
        .insert(designSnapshots)
        .values({
          slug: newSlug(),
          ownerId: user.id,
          designId: null,
          title: challenge.title,
          graph: withTitle(graph, challenge.title),
          scenario: challenge.scenario,
          seed: PRACTICE_SEED,
        })
        .returning({ id: designSnapshots.id });
      const [sub] = await tx
        .insert(submissions)
        .values({
          challengeId: challenge.id,
          userId: user.id,
          snapshotId: snap!.id,
          status: 'queued',
        })
        .returning({ id: submissions.id });
      return sub!.id;
    });
    await deps.enqueueVerification(submissionId);
    res.status(202).json({ submissionId });
  });

  router.get('/:slug/leaderboard', async (req, res) => {
    const challenge = await findChallenge(req.params.slug);
    const { limit } = leaderboardQuery.parse(req.query);
    // Each user's cheapest passing submission (earliest on a tie), ranked by cost; equal
    // costs share a rank and the earlier one is listed first.
    const rows = await db.execute<{
      rank: string;
      username: string;
      avatar_url: string | null;
      cost_per_hour: string;
      finished_at: Date | string;
      id: string;
    }>(sql`
      select rank() over (order by best.cost_per_hour) as rank,
             best.username, best.avatar_url, best.cost_per_hour, best.finished_at, best.id
      from (
        select distinct on (s.user_id)
               s.id, s.cost_per_hour, s.finished_at, u.username, u.avatar_url
        from submissions s
        join users u on u.id = s.user_id
        where s.challenge_id = ${challenge.id} and s.passed
        order by s.user_id, s.cost_per_hour asc, s.finished_at asc
      ) best
      order by best.cost_per_hour asc, best.finished_at asc
      limit ${limit}
    `);
    const entries: LeaderboardEntryDto[] = rows.map((r) => ({
      rank: Number(r.rank),
      username: r.username,
      avatarUrl: r.avatar_url,
      costPerHour: Number(r.cost_per_hour),
      finishedAt: new Date(r.finished_at).toISOString(),
      submissionId: r.id,
    }));
    res.json({ challenge: toChallengeSummary(challenge), entries });
  });

  return router;
}
