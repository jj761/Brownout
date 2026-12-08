// /api/designs: the owner's saved designs. Others get 404, never 403
// (amendment A19), and updates use optimistic concurrency on `version`.
import {
  designSchema,
  scenarioSchema,
  validateDesign,
  type Design,
  type Scenario,
} from '@brownout/shared';
import { and, desc, eq, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireUser } from '../auth/sessions';
import type { Db } from '../db/client';
import { designs } from '../db/schema';
import { toDesignDto, toDesignListItem } from '../dto';
import { HttpError, notFound } from '../http/errors';

export const titleSchema = z.string().trim().min(1).max(80);

const designBody = z.strictObject({
  title: titleSchema,
  graph: designSchema,
  scenario: scenarioSchema,
});
const updateBody = designBody.extend({ version: z.number().int().min(1) });

/** Errors that make a design unusable rather than merely unfinished. */
const STRUCTURAL = new Set([
  'DUPLICATE_NODE_ID',
  'DUPLICATE_EDGE_ID',
  'EDGE_UNKNOWN_NODE',
  'SELF_LOOP',
  'DUPLICATE_EDGE',
  'FAULT_UNKNOWN_NODE',
  'FAULT_UNKNOWN_EDGE',
]);

/**
 * Drafts may be incomplete (no client yet, unreachable nodes), so saving rejects only
 * structural errors. Sharing (snapshots) requires a design without any error.
 */
export function assertStructurallySound(graph: Design, scenario: Scenario): void {
  const issues = validateDesign(graph, scenario).filter(
    (i) => i.severity === 'error' && STRUCTURAL.has(i.code),
  );
  if (issues.length > 0) {
    throw new HttpError(400, 'DESIGN_INVALID', 'The design is malformed.', { issues });
  }
}

/** The stored graph carries the design's title too. */
export function withTitle(graph: Design, title: string): Design {
  return { ...graph, meta: { ...graph.meta, title } };
}

export const uuidParam = z.uuid();

export function designsRouter(db: Db): Router {
  const router = Router();
  router.use(requireUser);

  router.get('/', async (req, res) => {
    const rows = await db
      .select({ id: designs.id, title: designs.title, updatedAt: designs.updatedAt })
      .from(designs)
      .where(eq(designs.ownerId, currentUser(req).id))
      .orderBy(desc(designs.updatedAt))
      .limit(500);
    res.json({ designs: rows.map(toDesignListItem) });
  });

  router.post('/', async (req, res) => {
    const body = designBody.parse(req.body);
    assertStructurallySound(body.graph, body.scenario);
    const [row] = await db
      .insert(designs)
      .values({
        ownerId: currentUser(req).id,
        title: body.title,
        graph: withTitle(body.graph, body.title),
        scenario: body.scenario,
      })
      .returning();
    res.status(201).json({ design: toDesignDto(row!) });
  });

  router.get('/:id', async (req, res) => {
    const id = uuidParam.safeParse(req.params.id);
    if (!id.success) throw notFound('Design not found');
    const [row] = await db
      .select()
      .from(designs)
      .where(and(eq(designs.id, id.data), eq(designs.ownerId, currentUser(req).id)))
      .limit(1);
    if (row === undefined) throw notFound('Design not found');
    res.json({ design: toDesignDto(row) });
  });

  router.put('/:id', async (req, res) => {
    const id = uuidParam.safeParse(req.params.id);
    if (!id.success) throw notFound('Design not found');
    const body = updateBody.parse(req.body);
    assertStructurallySound(body.graph, body.scenario);
    const owner = currentUser(req).id;
    // One statement: the version check and the write cannot interleave with another save.
    const [row] = await db
      .update(designs)
      .set({
        title: body.title,
        graph: withTitle(body.graph, body.title),
        scenario: body.scenario,
        version: sql`${designs.version} + 1`,
        updatedAt: sql`now()`,
      })
      .where(
        and(eq(designs.id, id.data), eq(designs.ownerId, owner), eq(designs.version, body.version)),
      )
      .returning();
    if (row !== undefined) {
      res.json({ design: toDesignDto(row) });
      return;
    }
    const [current] = await db
      .select({ version: designs.version })
      .from(designs)
      .where(and(eq(designs.id, id.data), eq(designs.ownerId, owner)))
      .limit(1);
    if (current === undefined) throw notFound('Design not found');
    throw new HttpError(409, 'VERSION_CONFLICT', 'The design was changed elsewhere.', {
      currentVersion: current.version,
    });
  });

  router.delete('/:id', async (req, res) => {
    const id = uuidParam.safeParse(req.params.id);
    if (!id.success) throw notFound('Design not found');
    const deleted = await db
      .delete(designs)
      .where(and(eq(designs.id, id.data), eq(designs.ownerId, currentUser(req).id)))
      .returning({ id: designs.id });
    if (deleted.length === 0) throw notFound('Design not found');
    res.status(204).end();
  });

  return router;
}
