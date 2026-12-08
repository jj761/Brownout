import type { AddressInfo } from 'node:net';
import { makeNode, type SubmissionDto } from '@brownout/shared';
import { eq } from 'drizzle-orm';
import pino from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedChallenges } from '../../src/challenges/seed';
import { hiddenSeeds } from '../../src/challenges/seeds';
import { challenges, designSnapshots, submissions, users } from '../../src/db/schema';
import { startJobs } from '../../src/jobs/boss';
import { verifySubmission } from '../../src/jobs/verifySubmission';
import { SubmissionEvents } from '../../src/realtime/notify';
import { SimPool } from '../../src/sim/pool';
import { otherChallenge, REFERENCE_MARKER, TINY_SLUG, tinyChallenge } from './challengeFixture';
import {
  anonymous,
  closeTestDatabase,
  loginAs,
  NO_LIMITS,
  testApp,
  testDatabase,
  testDatabaseUrl,
  truncateAll,
  type Agent,
} from './support';

const SECRET = 'integration-test-secret';
const log = pino({ level: 'silent' });
const database = testDatabase();
const pool = new SimPool({ size: 1, wallTimeoutMs: 60_000 });
const events = new SubmissionEvents(database.sql);

/** Submissions "queued" by the app under test; verified on demand by the test. */
let queued: string[] = [];
const enqueueVerification = (id: string) => {
  queued.push(id);
  return Promise.resolve();
};
const verify = (id: string) => verifySubmission({ database, pool, log }, id);

beforeAll(() => events.start());
beforeEach(async () => {
  queued = [];
  await truncateAll(database);
  await seedChallenges(database.db, SECRET, [tinyChallenge, otherChallenge]);
});
afterAll(async () => {
  await events.close();
  await pool.close();
  await closeTestDatabase();
});

const app = () => testApp({ enqueueVerification, events });
const reference = () => structuredClone(tinyChallenge.reference);
const submit = (agent: Agent, graph = reference(), slug = TINY_SLUG) =>
  agent.post(`/api/challenges/${slug}/submissions`).send({ graph });

async function submitAndVerify(agent: Agent, graph = reference()): Promise<string> {
  const res = await submit(agent, graph);
  expect(res.status).toBe(202);
  await verify(res.body.submissionId as string);
  return res.body.submissionId as string;
}

describe('challenge catalog', () => {
  it('lists published challenges in order, with solved flags only when logged in', async () => {
    const a = app();
    const anon = await anonymous(a).get('/api/challenges');
    expect(anon.body.challenges).toEqual([
      { slug: TINY_SLUG, title: 'Tiny Test', difficulty: 1 },
      { slug: 'other-test', title: 'Other Test', difficulty: 1 },
    ]);

    const alice = await loginAs(a, 'alice');
    await submitAndVerify(alice);
    const mine = await alice.get('/api/challenges');
    expect(mine.body.challenges.map((c: { solved: boolean }) => c.solved)).toEqual([true, false]);
  });

  it('serves the brief with my best passing submission', async () => {
    const a = app();
    const alice = await loginAs(a, 'alice');
    const before = await alice.get(`/api/challenges/${TINY_SLUG}`);
    expect(before.body.challenge).toMatchObject({
      slug: TINY_SLUG,
      solved: false,
      myBest: null,
      rules: tinyChallenge.rules,
      scenario: tinyChallenge.scenario,
    });
    const id = await submitAndVerify(alice);
    const after = await alice.get(`/api/challenges/${TINY_SLUG}`);
    expect(after.body.challenge.solved).toBe(true);
    expect(after.body.challenge.myBest).toMatchObject({ submissionId: id });
    expect(after.body.challenge.myBest.costPerHour).toBeGreaterThan(0);
  });

  it('answers 404 for unknown and unpublished challenges', async () => {
    const a = app();
    await database.db
      .update(challenges)
      .set({ published: false })
      .where(eq(challenges.slug, 'other-test'));
    expect((await anonymous(a).get('/api/challenges/nope')).status).toBe(404);
    expect((await anonymous(a).get('/api/challenges/other-test')).status).toBe(404);
    expect((await anonymous(a).get('/api/challenges/Bad_Slug!')).status).toBe(404);
  });
});

describe('submitting', () => {
  it('requires a login', async () => {
    expect((await submit(anonymous(app()))).status).toBe(401);
  });

  it('queues a valid design and keeps it as a practice-seed snapshot', async () => {
    const alice = await loginAs(app(), 'alice');
    const res = await submit(alice);
    expect(res.status).toBe(202);
    expect(queued).toEqual([res.body.submissionId]);
    const [row] = await database.db
      .select({ status: submissions.status, seed: designSnapshots.seed })
      .from(submissions)
      .innerJoin(designSnapshots, eq(designSnapshots.id, submissions.snapshotId))
      .where(eq(submissions.id, res.body.submissionId as string));
    expect(row).toEqual({ status: 'queued', seed: 'practice' });
  });

  it('refuses designs that break the rules', async () => {
    const alice = await loginAs(app(), 'alice');
    const expectIssue = async (graph: unknown, code: string) => {
      const res = await alice.post(`/api/challenges/${TINY_SLUG}/submissions`).send({ graph });
      expect(res.status).toBe(400);
      const codes = (res.body.error.details?.issues ?? []).map((i: { code: string }) => i.code);
      expect(codes).toContain(code);
    };

    const withCache = reference();
    withCache.nodes.push(makeNode('cache', 'cache', 'Cache', { x: 0, y: 0 }));
    withCache.edges.push({ ...withCache.edges[1]!, id: 'api-cache', target: 'cache' });
    withCache.edges.push({ ...withCache.edges[1]!, id: 'cache-db', source: 'cache' });
    await expectIssue(withCache, 'COMPONENT_NOT_ALLOWED');

    const fasterClient = reference();
    fasterClient.edges[0]!.config.retry.maxAttempts = 3;
    await expectIssue(fasterClient, 'CHALLENGE_CLIENT_EDGE');

    const fasterDisk = reference();
    const db = fasterDisk.nodes.find((n) => n.type === 'database')!;
    if (db.type === 'database') db.config.readTime = { kind: 'deterministic', valueMs: 0.1 };
    await expectIssue(fasterDisk, 'PHYSICS_LOCKED');

    const renamed = reference();
    renamed.nodes[0]!.id = 'users';
    renamed.edges[0]!.source = 'users';
    await expectIssue(renamed, 'CHALLENGE_CLIENT');

    expect(queued).toEqual([]);
  });

  it('limits submissions per user per hour', async () => {
    const a = testApp({
      enqueueVerification,
      events,
      limits: { ...NO_LIMITS, submissionsPerHour: 2 },
    });
    const alice = await loginAs(a, 'alice');
    const bob = await loginAs(a, 'bob');
    expect((await submit(alice)).status).toBe(202);
    expect((await submit(alice)).status).toBe(202);
    const third = await submit(alice);
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe('SUBMISSION_LIMIT');
    expect((await submit(bob)).status).toBe(202);
  });

  it('answers 503 when this process cannot verify', async () => {
    const alice = await loginAs(testApp({ events }), 'alice');
    expect((await submit(alice)).status).toBe(503);
  });
});

describe('verification', () => {
  it('passes the reference design on every hidden seed', async () => {
    const alice = await loginAs(app(), 'alice');
    const id = await submitAndVerify(alice);
    const res = await alice.get(`/api/submissions/${id}`);
    const sub = res.body.submission as SubmissionDto;
    expect(sub.status).toBe('passed');
    expect(sub.passed).toBe(true);
    expect(sub.results?.map((r) => r.seed)).toEqual([
      'hidden-1',
      'hidden-2',
      'hidden-3',
      'hidden-4',
      'hidden-5',
    ]);
    expect(sub.costPerHour).toBe(Math.max(...sub.results!.map((r) => r.costPerHour)));
    expect(sub.startedAt).not.toBeNull();
    expect(sub.finishedAt).not.toBeNull();
  });

  it('fails a design that misses a goal', async () => {
    const alice = await loginAs(app(), 'alice');
    const id = await submitAndVerify(alice, structuredClone(tinyChallenge.starter));
    const sub = (await alice.get(`/api/submissions/${id}`)).body.submission as SubmissionDto;
    expect(sub.status).toBe('failed');
    expect(sub.passed).toBe(false);
    expect(sub.results?.some((r) => r.checks.some((c) => !c.pass))).toBe(true);
  });

  it('records an error when a run cannot finish', async () => {
    const alice = await loginAs(app(), 'alice');
    const res = await submit(alice);
    const slow = new SimPool({ size: 1, wallTimeoutMs: 1 });
    try {
      await verifySubmission({ database, pool: slow, log }, res.body.submissionId as string);
    } finally {
      await slow.close();
    }
    const sub = (await alice.get(`/api/submissions/${res.body.submissionId}`)).body
      .submission as SubmissionDto;
    expect(sub.status).toBe('error');
    expect(sub.error).toMatch(/too long/);
    expect(sub.passed).toBeNull();
  });

  it('leaves a finished submission alone when its job runs again', async () => {
    const alice = await loginAs(app(), 'alice');
    const id = await submitAndVerify(alice);
    const before = (await alice.get(`/api/submissions/${id}`)).body.submission;
    await verify(id);
    expect((await alice.get(`/api/submissions/${id}`)).body.submission).toEqual(before);
  });

  it('runs through the pg-boss queue', async () => {
    const jobs = await startJobs({
      databaseUrl: testDatabaseUrl(),
      concurrency: 1,
      verify,
      log,
    });
    try {
      const alice = await loginAs(
        testApp({ enqueueVerification: jobs.enqueueVerification, events }),
        'alice',
      );
      const res = await submit(alice);
      const id = res.body.submissionId as string;
      const deadline = Date.now() + 30_000;
      let status = 'queued';
      while (Date.now() < deadline && (status === 'queued' || status === 'running')) {
        await new Promise((r) => setTimeout(r, 250));
        status = (await alice.get(`/api/submissions/${id}`)).body.submission.status as string;
      }
      expect(status).toBe('passed');
    } finally {
      await jobs.stop();
    }
  }, 60_000);
});

describe('submission visibility', () => {
  it('is public, but only the submitter gets the design link', async () => {
    const a = app();
    const alice = await loginAs(a, 'alice');
    const bob = await loginAs(a, 'bob');
    const id = await submitAndVerify(alice);
    const own = (await alice.get(`/api/submissions/${id}`)).body.submission;
    expect(own.snapshotSlug).toMatch(/^[0-9A-Za-z]{10}$/);
    expect(own.username).toBe('alice');
    const other = (await bob.get(`/api/submissions/${id}`)).body.submission;
    expect(other.snapshotSlug).toBeUndefined();
    const anon = (await anonymous(a).get(`/api/submissions/${id}`)).body.submission;
    expect(anon.snapshotSlug).toBeUndefined();
    // The snapshot replays the practice seed, never a hidden one.
    const snap = (await anonymous(a).get(`/api/snapshots/${own.snapshotSlug}`)).body.snapshot;
    expect(snap.seed).toBe('practice');
  });

  it('answers 404 for unknown ids', async () => {
    const a = app();
    expect((await anonymous(a).get('/api/submissions/not-a-uuid')).status).toBe(404);
    expect(
      (await anonymous(a).get('/api/submissions/00000000-0000-4000-8000-000000000000')).status,
    ).toBe(404);
  });

  it('never exposes reference designs or hidden seeds', async () => {
    const a = app();
    const alice = await loginAs(a, 'alice');
    const id = await submitAndVerify(alice);
    const bodies = await Promise.all(
      [
        '/api/challenges',
        `/api/challenges/${TINY_SLUG}`,
        `/api/challenges/${TINY_SLUG}/leaderboard`,
        `/api/submissions/${id}`,
      ].map(async (path) => JSON.stringify((await alice.get(path)).body)),
    );
    const secrets = [
      'referenceGraph',
      'reference_graph',
      'hiddenSeeds',
      'hidden_seeds',
      REFERENCE_MARKER,
      ...hiddenSeeds(TINY_SLUG, SECRET),
    ];
    for (const body of bodies) {
      for (const s of secrets) expect(body).not.toContain(s);
    }
  });
});

describe('leaderboard', () => {
  async function user(username: string): Promise<string> {
    const [u] = await database.db.insert(users).values({ username }).returning();
    return u!.id;
  }

  async function finished(userId: string, cost: number | null, passed: boolean, at: string) {
    const [c] = await database.db.select().from(challenges).where(eq(challenges.slug, TINY_SLUG));
    const [snap] = await database.db
      .insert(designSnapshots)
      .values({
        slug: Math.random().toString(36).slice(2, 12).padEnd(10, '0'),
        ownerId: userId,
        title: 't',
        graph: reference(),
        scenario: tinyChallenge.scenario,
        seed: 'practice',
      })
      .returning();
    await database.db.insert(submissions).values({
      challengeId: c!.id,
      userId,
      snapshotId: snap!.id,
      status: passed ? 'passed' : 'failed',
      passed,
      costPerHour: cost,
      finishedAt: new Date(at),
    });
  }

  it("ranks each player's cheapest pass; equal costs share a rank, earlier first", async () => {
    const [ana, ben, cid, dee] = await Promise.all(['ana', 'ben', 'cid', 'dee'].map(user));
    await finished(ana!, 0.5, true, '2026-01-01T00:00:00Z');
    await finished(ana!, 0.3, true, '2026-01-03T00:00:00Z');
    await finished(ben!, 0.3, true, '2026-01-02T00:00:00Z');
    await finished(cid!, 0.2, true, '2026-01-04T00:00:00Z');
    await finished(dee!, 0.1, false, '2026-01-01T00:00:00Z');

    const res = await anonymous(app()).get(`/api/challenges/${TINY_SLUG}/leaderboard`);
    expect(res.status).toBe(200);
    expect(
      res.body.entries.map((e: { rank: number; username: string; costPerHour: number }) => [
        e.rank,
        e.username,
        e.costPerHour,
      ]),
    ).toEqual([
      [1, 'cid', 0.2],
      [2, 'ben', 0.3],
      [2, 'ana', 0.3],
    ]);

    const top1 = await anonymous(app()).get(`/api/challenges/${TINY_SLUG}/leaderboard?limit=1`);
    expect(top1.body.entries).toHaveLength(1);
  });
});

describe('live updates', () => {
  async function listen(): Promise<{ url: string; close: () => Promise<void> }> {
    const server = app().listen(0);
    await new Promise<void>((r) => server.once('listening', () => r()));
    const { port } = server.address() as AddressInfo;
    return {
      url: `http://127.0.0.1:${port}`,
      close: () =>
        new Promise((r) => {
          server.closeAllConnections();
          server.close(() => r());
        }),
    };
  }

  /** Reads the stream until the server closes it; returns the submission events. */
  async function readEvents(res: Response, onFirst?: () => void): Promise<SubmissionDto[]> {
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let text = '';
    const out: SubmissionDto[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      text += value;
      let end: number;
      while ((end = text.indexOf('\n\n')) >= 0) {
        const block = text.slice(0, end);
        text = text.slice(end + 2);
        const data = block.split('\n').find((l) => l.startsWith('data: '));
        if (data === undefined) continue;
        out.push(JSON.parse(data.slice(6)) as SubmissionDto);
        if (out.length === 1) onFirst?.();
      }
    }
    return out;
  }

  it('streams every status change and closes once the verdict is in', async () => {
    const alice = await loginAs(app(), 'alice');
    const id = (await submit(alice)).body.submissionId as string;
    const server = await listen();
    try {
      const res = await fetch(`${server.url}/api/submissions/${id}/events`);
      expect(res.headers.get('content-type')).toMatch(/text\/event-stream/);
      const seen = await readEvents(res, () => void verify(id));
      expect(seen.map((s) => s.status)).toEqual(['queued', 'running', 'passed']);
      expect(seen.at(-1)?.costPerHour).toBeGreaterThan(0);
      expect(events.subscriberCount()).toBe(0);
    } finally {
      await server.close();
    }
  });

  it('sends a finished submission once and closes', async () => {
    const alice = await loginAs(app(), 'alice');
    const id = await submitAndVerify(alice);
    const server = await listen();
    try {
      const res = await fetch(`${server.url}/api/submissions/${id}/events`);
      const seen = await readEvents(res);
      expect(seen.map((s) => s.status)).toEqual(['passed']);
    } finally {
      await server.close();
    }
  });

  it('answers 404 before opening a stream for an unknown submission', async () => {
    const server = await listen();
    try {
      const res = await fetch(
        `${server.url}/api/submissions/00000000-0000-4000-8000-000000000000/events`,
      );
      expect(res.status).toBe(404);
    } finally {
      await server.close();
    }
  });
});
