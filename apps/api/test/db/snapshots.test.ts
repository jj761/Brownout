import type { Scenario } from '@brownout/shared';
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

/** The sample scenario with one live-injected crash converted to a scheduled fault. */
function withFault(): Scenario {
  const { graph, scenario } = sample();
  const api = graph.nodes.find((n) => n.type === 'service')!;
  return {
    ...scenario,
    faults: [
      { atMs: 12_345, durationMs: 5000, fault: { kind: 'crash', nodeId: api.id, replica: 'all' } },
    ],
  };
}

async function share(agent: Agent, extra: Record<string, unknown> = {}) {
  return agent.post('/api/snapshots').send({
    title: 'Shared',
    graph: sample().graph,
    scenario: withFault(),
    seed: 'seed-1',
    ...extra,
  });
}

describe('snapshots', () => {
  it('creates a snapshot that anyone can read back exactly', async () => {
    const app = testApp();
    const ada = await loginAs(app, 'ada');
    const res = await share(ada);
    expect(res.status).toBe(201);
    expect(res.body.slug).toMatch(/^[0-9A-Za-z]{10}$/);

    const got = await anonymous(app).get(`/api/snapshots/${res.body.slug}`);
    expect(got.status).toBe(200);
    const snap = got.body.snapshot;
    expect(snap).toMatchObject({
      slug: res.body.slug,
      title: 'Shared',
      seed: 'seed-1',
      username: 'ada',
    });
    expect(snap.scenario).toEqual(withFault());
    expect(snap.graph.nodes).toEqual(sample().graph.nodes);
    expect(JSON.stringify(got.body)).not.toMatch(/owner/i);
  });

  it('requires a login to share', async () => {
    const res = await share(anonymous(testApp()));
    expect(res.status).toBe(401);
  });

  it('refuses to share a design with errors', async () => {
    const ada = await loginAs(testApp(), 'ada');
    const { graph } = sample();
    const res = await share(ada, { graph: { ...graph, edges: [] } });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('DESIGN_INVALID');
    expect(res.body.error.details.issues.length).toBeGreaterThan(0);
  });

  it("refuses to link someone else's design", async () => {
    const app = testApp();
    const ada = await loginAs(app, 'ada');
    const bob = await loginAs(app, 'bob');
    const design = await ada.post('/api/designs').send({ title: 'a', ...sample() });
    const res = await share(bob, { designId: design.body.design.id });
    expect(res.status).toBe(404);
  });

  it('keeps the snapshot when its design is deleted', async () => {
    const app = testApp();
    const ada = await loginAs(app, 'ada');
    const design = await ada.post('/api/designs').send({ title: 'a', ...sample() });
    const id = design.body.design.id as string;
    const { body } = await share(ada, { designId: id });
    await ada.delete(`/api/designs/${id}`).set('Content-Type', 'application/json');
    expect((await anonymous(app).get(`/api/snapshots/${body.slug}`)).status).toBe(200);
  });

  it('answers 404 for unknown or malformed slugs', async () => {
    const app = testApp();
    expect((await anonymous(app).get('/api/snapshots/AAAAAAAAAA')).status).toBe(404);
    expect((await anonymous(app).get('/api/snapshots/bad')).status).toBe(404);
  });

  it('forks a snapshot into a new design of the caller', async () => {
    const app = testApp();
    const ada = await loginAs(app, 'ada');
    const bob = await loginAs(app, 'bob');
    const { body } = await share(ada);

    const anon = await anonymous(app)
      .post(`/api/snapshots/${body.slug}/fork`)
      .set('Content-Type', 'application/json');
    expect(anon.status).toBe(401);

    const fork = await bob
      .post(`/api/snapshots/${body.slug}/fork`)
      .set('Content-Type', 'application/json');
    expect(fork.status).toBe(201);
    const design = (await bob.get(`/api/designs/${fork.body.designId}`)).body.design;
    expect(design).toMatchObject({ title: 'Shared', version: 1 });
    expect(design.scenario).toEqual(withFault());
    expect((await ada.get(`/api/designs/${fork.body.designId}`)).status).toBe(404);
  });
});
