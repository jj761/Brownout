// A tiny challenge for the integration tests: a few seconds of light traffic, so the
// whole verification pipeline runs in well under a second per seed.
import {
  applyPhysics,
  CHALLENGE_CLIENT_ID,
  CLIENT_EDGE_TIMEOUT_MS,
  DEFAULT_PHYSICS,
  defaultEdgeConfig,
  defaultScenario,
  DesignBuilder,
  type ChallengeRules,
  type Design,
} from '@brownout/shared';
import type { ChallengeDefinition } from '../../src/challenges/definitions';

export const TINY_SLUG = 'tiny-test';
/** Appears only in the reference design: must never show up in a response. */
export const REFERENCE_MARKER = 'reference-only-design-title';

const rules: ChallengeRules = {
  allowedComponents: ['service', 'database'],
  physics: DEFAULT_PHYSICS,
  clientEdge: { ...defaultEdgeConfig(), timeoutMs: CLIENT_EDGE_TIMEOUT_MS },
  requireDrainedQueues: false,
};

export function tinyDesign(title: string, workers: number, queueCapacity: number): Design {
  const d = new DesignBuilder(title)
    .add('client', CHALLENGE_CLIENT_ID, {}, { name: 'Users' })
    .add('service', 'api', { replicas: 1, workers, queueCapacity }, { name: 'API' })
    .add('database', 'db', {}, { name: 'Database' })
    .connect(CHALLENGE_CLIENT_ID, 'api')
    .connect('api', 'db')
    .build();
  for (const e of d.edges) {
    if (e.source === CHALLENGE_CLIENT_ID) e.config = structuredClone(rules.clientEdge);
  }
  return applyPhysics(d, rules.physics);
}

export const tinyChallenge: ChallengeDefinition = {
  slug: TINY_SLUG,
  title: 'Tiny Test',
  difficulty: 1,
  sortOrder: 0,
  descriptionMd: 'A tiny challenge for tests.',
  scenario: {
    ...defaultScenario(),
    durationMs: 4000,
    warmupMs: 1000,
    traffic: { ...defaultScenario().traffic, shape: { kind: 'constant', rps: 200 } },
    slos: { p99Ms: 500, maxErrorRate: 0.01 },
    budgetPerHour: 1,
  },
  rules,
  starter: tinyDesign('Tiny starter', 1, 1),
  reference: tinyDesign(REFERENCE_MARKER, 16, 100),
};

export const otherChallenge: ChallengeDefinition = {
  ...tinyChallenge,
  slug: 'other-test',
  title: 'Other Test',
  sortOrder: 1,
};
