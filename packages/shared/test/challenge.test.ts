import { describe, expect, it } from 'vitest';
import {
  applyPhysics,
  CHALLENGE_CLIENT_ID,
  DEFAULT_PHYSICS,
  defaultEdgeConfig,
  DesignBuilder,
  evaluateChallengeRun,
  validateChallengeDesign,
  type ChallengeRules,
  type Design,
  type RunSummary,
} from '../src/index';

const rules: ChallengeRules = {
  allowedComponents: ['loadBalancer', 'service', 'database'],
  physics: DEFAULT_PHYSICS,
  clientEdge: defaultEdgeConfig(),
  requireDrainedQueues: false,
};

function valid(): Design {
  const d = new DesignBuilder('t')
    .add('client', CHALLENGE_CLIENT_ID)
    .add('service', 'api')
    .add('database', 'db')
    .connect(CHALLENGE_CLIENT_ID, 'api')
    .connect('api', 'db')
    .build();
  for (const e of d.edges)
    if (e.source === CHALLENGE_CLIENT_ID) e.config = structuredClone(rules.clientEdge);
  return applyPhysics(d, rules.physics);
}

const codes = (d: Design, r = rules) => validateChallengeDesign(d, r).map((i) => i.code);

describe('validateChallengeDesign', () => {
  it('accepts a design that follows the rules', () => {
    expect(codes(valid())).toEqual([]);
  });

  it('ignores key order in locked values (jsonb reorders keys)', () => {
    const reordered = structuredClone(rules);
    reordered.physics.serviceTime = { p99Ms: 25, meanMs: 5, kind: 'lognormal' };
    const { retry } = reordered.clientEdge;
    reordered.clientEdge.retry = Object.fromEntries(
      Object.entries(retry).reverse(),
    ) as typeof retry;
    expect(codes(valid(), reordered)).toEqual([]);
  });

  it('requires the client to keep its id and its edge settings', () => {
    const renamed = valid();
    renamed.nodes[0]!.id = 'users';
    for (const e of renamed.edges) if (e.source === CHALLENGE_CLIENT_ID) e.source = 'users';
    expect(codes(renamed)).toContain('CHALLENGE_CLIENT');

    const edited = valid();
    edited.edges[0]!.config.timeoutMs += 1;
    expect(codes(edited)).toContain('CHALLENGE_CLIENT_EDGE');
  });

  it('refuses components the challenge does not allow', () => {
    const d = new DesignBuilder('t')
      .add('client', CHALLENGE_CLIENT_ID)
      .add('cache', 'cache')
      .add('database', 'db')
      .connect(CHALLENGE_CLIENT_ID, 'cache')
      .connect('cache', 'db')
      .build();
    d.edges[0]!.config = structuredClone(rules.clientEdge);
    expect(codes(applyPhysics(d, rules.physics))).toEqual(['COMPONENT_NOT_ALLOWED']);
  });

  it('locks physics on nodes and edges', () => {
    const fast = valid();
    const db = fast.nodes.find((n) => n.type === 'database')!;
    if (db.type === 'database') db.config.readTime = { kind: 'deterministic', valueMs: 0.1 };
    expect(codes(fast)).toEqual(['PHYSICS_LOCKED']);

    const skip = valid();
    skip.edges[1]!.config.callProbability = 0.5;
    expect(codes(skip)).toEqual(['PHYSICS_LOCKED']);

    const near = valid();
    near.edges[1]!.config.latencyMs = 0;
    expect(codes(near)).toEqual(['PHYSICS_LOCKED']);
  });

  it('requires a database and no dead ends', () => {
    const noDb = valid();
    noDb.nodes = noDb.nodes.filter((n) => n.type !== 'database');
    noDb.edges = noDb.edges.filter((e) => e.target !== 'db');
    expect(codes(noDb)).toEqual(expect.arrayContaining(['NO_DATABASE', 'DEAD_END']));

    const readsOnly = valid();
    readsOnly.edges[1]!.config.appliesTo = 'read';
    expect(codes(readsOnly)).toEqual(['DEAD_END']);
  });
});

describe('applyPhysics', () => {
  it('sets every locked field and leaves the input untouched', () => {
    const d = valid();
    const slow = { ...DEFAULT_PHYSICS, edgeLatencyMs: 7, dbContentionAlpha: 3 };
    const out = applyPhysics(d, slow);
    expect(out.edges.every((e) => e.config.latencyMs === 7)).toBe(true);
    const db = out.nodes.find((n) => n.type === 'database')!;
    expect(db.type === 'database' && db.config.contentionAlpha).toBe(3);
    expect(d.edges[1]!.config.latencyMs).toBe(DEFAULT_PHYSICS.edgeLatencyMs);
  });
});

describe('evaluateChallengeRun', () => {
  const summary = (pass: boolean, backlog = 0, dead = 0) =>
    ({
      slo: { pass, results: [{ name: 'p99Ms', target: 100, actual: pass ? 50 : 150, pass }] },
      nodes: [{ queue: { backlogAtEnd: backlog, deadLettered: dead } }, {}],
    }) as unknown as RunSummary;

  it('passes only when every SLO passes', () => {
    expect(evaluateChallengeRun(summary(true), rules).pass).toBe(true);
    expect(evaluateChallengeRun(summary(false), rules).pass).toBe(false);
  });

  it('checks drained queues only when the challenge requires it', () => {
    const drain = { requireDrainedQueues: true };
    expect(evaluateChallengeRun(summary(true, 3), rules).pass).toBe(true);
    const r = evaluateChallengeRun(summary(true, 3, 2), drain);
    expect(r.pass).toBe(false);
    expect(r.checks.at(-1)).toEqual({ name: 'queuesDrained', target: 0, actual: 5, pass: false });
    expect(evaluateChallengeRun(summary(true), drain).pass).toBe(true);
  });
});
