// /api/snapshots: immutable, publicly readable copies of a design with its scenario and
// seed, so a share link replays the exact run.
import { designSchema, hasErrors, newSlug, scenarioSchema, validateDesign } from '@brownout/shared';
import { and, eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireUser } from '../auth/sessions';
import type { Db } from '../db/client';
import { isUniqueViolation } from '../db/errors';
import { designs, designSnapshots, users } from '../db/schema';
import { toSnapshotDto } from '../dto';
import { HttpError, notFound } from '../http/errors';
import { titleSchema, uuidParam, withTitle } from './designs';

const snapshotBody = z.strictObject({
  designId: uuidParam.optional(),
  title: titleSchema,
  graph: designSchema,
  scenario: scenarioSchema,
  seed: z.string().trim().min(1).max(40),
});

const slugParam = z.string().regex(/^[0-9A-Za-z]{10}$/);

export function snapshotsRouter(db: Db): Router {
  const router = Router();

  async function findSnapshot(rawSlug: unknown) {
    const slug = slugParam.safeParse(rawSlug);
    if (!slug.success) throw notFound('Snapshot not found');
    const [row] = await db
      .select({ snapshot: designSnapshots, username: users.username })
      .from(designSnapshots)
      .innerJoin(users, eq(users.id, designSnapshots.ownerId))
      .where(eq(designSnapshots.slug, slug.data))
      .limit(1);
    if (row === undefined) throw notFound('Snapshot not found');
    return row;
  }

  router.post('/', requireUser, async (req, res) => {
    const body = snapshotBody.parse(req.body);
    const owner = currentUser(req).id;
    // A share link must run: no validation errors at all, not just structural ones.
    const issues = validateDesign(body.graph, body.scenario);
    if (hasErrors(issues)) {
      throw new HttpError(400, 'DESIGN_INVALID', 'Fix the design errors before sharing.', {
        issues: issues.filter((i) => i.severity === 'error'),
      });
    }
    if (body.designId !== undefined) {
      const [own] = await db
        .select({ id: designs.id })
        .from(designs)
        .where(and(eq(designs.id, body.designId), eq(designs.ownerId, owner)))
        .limit(1);
      if (own === undefined) throw notFound('Design not found');
    }
    for (let attempt = 0; ; attempt++) {
      const slug = newSlug();
      try {
        await db.insert(designSnapshots).values({
          slug,
          ownerId: owner,
          designId: body.designId ?? null,
          title: body.title,
          graph: withTitle(body.graph, body.title),
          scenario: body.scenario,
          seed: body.seed,
        });
        res.status(201).json({ slug });
        return;
      } catch (err) {
        if (!isUniqueViolation(err) || attempt >= 3) throw err;
      }
    }
  });

  router.get('/:slug', async (req, res) => {
    const { snapshot, username } = await findSnapshot(req.params.slug);
    res.json({ snapshot: toSnapshotDto(snapshot, username) });
  });

  router.post('/:slug/fork', requireUser, async (req, res) => {
    const { snapshot } = await findSnapshot(req.params.slug);
    const [row] = await db
      .insert(designs)
      .values({
        ownerId: currentUser(req).id,
        title: snapshot.title,
        graph: snapshot.graph,
        scenario: snapshot.scenario,
      })
      .returning({ id: designs.id });
    res.status(201).json({ designId: row!.id });
  });

  return router;
}
