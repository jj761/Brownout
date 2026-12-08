import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  anonymous,
  closeTestDatabase,
  loginAs,
  sample,
  testApp,
  testDatabase,
  truncateAll,
  type Agent,
} from './support';

beforeEach(() => truncateAll(testDatabase()));
afterAll(() => closeTestDatabase());

async function create(agent: Agent, title = 'My design') {
  const res = await agent.post('/api/designs').send({ title, ...sample() });
  expect(res.status).toBe(201);
  return res.body.design as { id: string; version: number; title: string };
}

describe('designs', () => {
  it('requires a login', async () => {
    const app = testApp();
    expect((await anonymous(app).get('/api/designs')).status).toBe(401);
    const res = await anonymous(app)
      .post('/api/designs')
      .send({ title: 'x', ...sample() });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('creates, lists, reads, updates and deletes', async () => {
    const ada = await loginAs(testApp(), 'ada');
    const design = await create(ada);
    expect(design).toMatchObject({ title: 'My design', version: 1 });

    const list = await ada.get('/api/designs');
    expect(list.body.designs).toEqual([
      { id: design.id, title: 'My design', updatedAt: expect.any(String) },
    ]);

    const got = await ada.get(`/api/designs/${design.id}`);
    expect(got.body.design.graph.meta.title).toBe('My design');
    expect(got.body.design.scenario).toEqual(sample().scenario);

    const put = await ada
      .put(`/api/designs/${design.id}`)
      .send({ title: 'Renamed', ...sample(), version: 1 });
    expect(put.status).toBe(200);
    expect(put.body.design).toMatchObject({ title: 'Renamed', version: 2 });
    expect(put.body.design.graph.meta.title).toBe('Renamed');

    expect(
      (await ada.delete(`/api/designs/${design.id}`).set('Content-Type', 'application/json'))
        .status,
    ).toBe(204);
    expect((await ada.get(`/api/designs/${design.id}`)).status).toBe(404);
  });

  it('answers a stale version with 409 and the current version', async () => {
    const ada = await loginAs(testApp(), 'ada');
    const design = await create(ada);
    await ada.put(`/api/designs/${design.id}`).send({ title: 'v2', ...sample(), version: 1 });
    const stale = await ada
      .put(`/api/designs/${design.id}`)
      .send({ title: 'mine', ...sample(), version: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toMatchObject({
      code: 'VERSION_CONFLICT',
      details: { currentVersion: 2 },
    });
    expect((await ada.get(`/api/designs/${design.id}`)).body.design.title).toBe('v2');
  });

  it("hides other users' designs behind 404", async () => {
    const app = testApp();
    const ada = await loginAs(app, 'ada');
    const bob = await loginAs(app, 'bob');
    const design = await create(ada);
    expect((await bob.get(`/api/designs/${design.id}`)).status).toBe(404);
    const put = await bob
      .put(`/api/designs/${design.id}`)
      .send({ title: 'x', ...sample(), version: 1 });
    expect(put.status).toBe(404);
    const del = await bob
      .delete(`/api/designs/${design.id}`)
      .set('Content-Type', 'application/json');
    expect(del.status).toBe(404);
    expect((await bob.get('/api/designs')).body.designs).toEqual([]);
    expect((await ada.get(`/api/designs/${design.id}`)).status).toBe(200);
  });

  it('answers 404 for ids that are not uuids', async () => {
    const ada = await loginAs(testApp(), 'ada');
    expect((await ada.get('/api/designs/not-a-uuid')).status).toBe(404);
  });

  it('validates the body with the shared schemas', async () => {
    const ada = await loginAs(testApp(), 'ada');
    const { graph, scenario } = sample();
    const bad = await ada
      .post('/api/designs')
      .send({ title: 'x', graph: { ...graph, nodes: 'nope' }, scenario });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
    expect(bad.body.error.details.issues.length).toBeGreaterThan(0);
    const noTitle = await ada.post('/api/designs').send({ title: '  ', graph, scenario });
    expect(noTitle.status).toBe(400);
  });

  it('accepts unfinished drafts but rejects malformed graphs', async () => {
    const ada = await loginAs(testApp(), 'ada');
    const { graph, scenario } = sample();
    const draft = await ada.post('/api/designs').send({
      title: 'draft',
      graph: { ...graph, nodes: graph.nodes.filter((n) => n.type !== 'client'), edges: [] },
      scenario,
    });
    expect(draft.status).toBe(201);

    const dangling = await ada.post('/api/designs').send({
      title: 'broken',
      graph: { ...graph, edges: [{ ...graph.edges[0]!, target: 'missing' }] },
      scenario,
    });
    expect(dangling.status).toBe(400);
    expect(dangling.body.error.code).toBe('DESIGN_INVALID');
  });

  it('rejects bodies over 300 kB', async () => {
    const ada = await loginAs(testApp(), 'ada');
    const res = await ada.post('/api/designs').send({ title: 'x'.repeat(320_000) });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('never exposes owner ids', async () => {
    const ada = await loginAs(testApp(), 'ada');
    const design = await create(ada);
    const text = JSON.stringify([
      (await ada.get(`/api/designs/${design.id}`)).body,
      (await ada.get('/api/designs')).body,
    ]);
    expect(text).not.toMatch(/owner/i);
  });
});
