// /api/submissions: one submission's status and results, as JSON or as a live stream.
import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db/client';
import { challenges, designSnapshots, submissions, users } from '../db/schema';
import { toSubmissionDto } from '../dto';
import { HttpError, notFound } from '../http/errors';
import type { SubmissionEvents } from '../realtime/notify';
import { streamSubmission } from '../realtime/sse';

const idParam = z.uuid();

export function submissionsRouter(deps: { db: Db; events?: SubmissionEvents }): Router {
  const { db } = deps;
  const router = Router();

  /** The submission as `viewerId` may see it: only the submitter gets the share link. */
  async function load(rawId: unknown, viewerId: string | undefined) {
    const id = idParam.safeParse(rawId);
    if (!id.success) throw notFound('Submission not found');
    const [row] = await db
      .select({
        submission: submissions,
        challenge: { slug: challenges.slug, title: challenges.title },
        username: users.username,
        snapshotSlug: designSnapshots.slug,
      })
      .from(submissions)
      .innerJoin(challenges, eq(challenges.id, submissions.challengeId))
      .innerJoin(users, eq(users.id, submissions.userId))
      .innerJoin(designSnapshots, eq(designSnapshots.id, submissions.snapshotId))
      .where(eq(submissions.id, id.data))
      .limit(1);
    if (row === undefined) throw notFound('Submission not found');
    const mine = viewerId !== undefined && viewerId === row.submission.userId;
    return toSubmissionDto(row.submission, {
      challenge: row.challenge,
      username: row.username,
      ...(mine ? { snapshotSlug: row.snapshotSlug } : {}),
    });
  }

  router.get('/:id', async (req, res) => {
    res.json({ submission: await load(req.params.id, req.user?.id) });
  });

  router.get('/:id/events', async (req, res) => {
    const events = deps.events;
    if (events === undefined) {
      throw new HttpError(503, 'EVENTS_UNAVAILABLE', 'Live updates are not running.');
    }
    const viewer = req.user?.id;
    const first = await load(req.params.id, viewer); // 404 before the stream opens
    await streamSubmission(req, res, {
      id: first.id,
      events,
      load: () => load(first.id, viewer),
    });
  });

  return router;
}
