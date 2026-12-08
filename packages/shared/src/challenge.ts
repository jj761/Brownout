// Challenge rules: what a submitted design may change, and how a run is judged.
// Shared by the editor (live feedback, "Test locally") and the API (verification).
import { z } from 'zod';
import type { Design, DesignNode, Dist, EdgeConfig, NodeType } from './design';
import { distSchema, edgeConfigSchema, nodeTypeSchema } from './design';
import type { RunSummary } from './summary';
import type { Issue } from './validateDesign';

/** Every challenge design has exactly this client node; it and its edge are locked. */
export const CHALLENGE_CLIENT_ID = 'client';

/** The seed "Test locally" uses; never one of a challenge's hidden seeds. */
export const PRACTICE_SEED = 'practice';

/**
 * Hardware and network constants of a challenge. A submission must use exactly these
 * values: otherwise the cheapest design would simply declare faster disks.
 */
export const challengePhysicsSchema = z.strictObject({
  serviceTime: distSchema,
  dbReadTime: distSchema,
  dbWriteTime: distSchema,
  dbContentionAlpha: z.number().min(0).max(100),
  cacheHitTime: distSchema,
  enqueueTime: distSchema,
  edgeLatencyMs: z.number().min(0).max(1000),
  provisioningDelayMs: z.number().min(0).max(600_000),
  failoverDelayMs: z.number().min(0).max(600_000),
});
export type ChallengePhysics = z.infer<typeof challengePhysicsSchema>;

export const challengeRulesSchema = z.strictObject({
  allowedComponents: z.array(nodeTypeSchema).min(1),
  physics: challengePhysicsSchema,
  /** The client's outgoing edge config; only its target may change. */
  clientEdge: edgeConfigSchema,
  /** Every message queue must end the run empty, with nothing dead-lettered. */
  requireDrainedQueues: z.boolean(),
});
export type ChallengeRules = z.infer<typeof challengeRulesSchema>;

export const DEFAULT_PHYSICS: ChallengePhysics = {
  serviceTime: { kind: 'lognormal', meanMs: 5, p99Ms: 25 },
  dbReadTime: { kind: 'lognormal', meanMs: 4, p99Ms: 20 },
  dbWriteTime: { kind: 'lognormal', meanMs: 10, p99Ms: 50 },
  dbContentionAlpha: 1,
  cacheHitTime: { kind: 'lognormal', meanMs: 0.5, p99Ms: 2 },
  enqueueTime: { kind: 'deterministic', valueMs: 1 },
  edgeLatencyMs: 1,
  provisioningDelayMs: 30_000,
  failoverDelayMs: 30_000,
};

/** Returns a copy of `design` with every physics-controlled field set to `physics`. */
export function applyPhysics(design: Design, physics: ChallengePhysics): Design {
  const out = structuredClone(design);
  for (const node of out.nodes) {
    switch (node.type) {
      case 'service':
        node.config.serviceTime = structuredClone(physics.serviceTime);
        node.config.autoscaling.provisioningDelayMs = physics.provisioningDelayMs;
        break;
      case 'database':
        node.config.readTime = structuredClone(physics.dbReadTime);
        node.config.writeTime = structuredClone(physics.dbWriteTime);
        node.config.contentionAlpha = physics.dbContentionAlpha;
        node.config.failover.delayMs = physics.failoverDelayMs;
        break;
      case 'cache':
        node.config.hitTime = structuredClone(physics.cacheHitTime);
        break;
      case 'messageQueue':
        node.config.enqueueTime = structuredClone(physics.enqueueTime);
        break;
      default:
        break;
    }
  }
  for (const edge of out.edges) {
    edge.config.latencyMs = physics.edgeLatencyMs;
    edge.config.callProbability = 1;
  }
  return out;
}

/** Which config fields a challenge locks, per node type (dotted paths, for the inspector). */
export const LOCKED_NODE_FIELDS: Partial<Record<NodeType, string[]>> = {
  service: ['serviceTime', 'autoscaling.provisioningDelayMs'],
  database: ['readTime', 'writeTime', 'contentionAlpha', 'failover.delayMs'],
  cache: ['hitTime'],
  messageQueue: ['enqueueTime'],
};
export const LOCKED_EDGE_FIELDS = ['latencyMs', 'callProbability'];

/** Structural equality for JSON values; key order is ignored (Postgres jsonb reorders keys). */
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every(
    (k) =>
      Object.hasOwn(b, k) &&
      sameJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  );
}

function sameDist(a: Dist, b: Dist): boolean {
  return sameJson(a, b);
}

function sameEdgeConfig(a: EdgeConfig, b: EdgeConfig): boolean {
  return (
    a.latencyMs === b.latencyMs &&
    a.timeoutMs === b.timeoutMs &&
    a.callProbability === b.callProbability &&
    a.appliesTo === b.appliesTo &&
    sameJson(a.retry, b.retry)
  );
}

function physicsMismatch(node: DesignNode, p: ChallengePhysics): string | null {
  switch (node.type) {
    case 'service':
      if (!sameDist(node.config.serviceTime, p.serviceTime)) return 'service time';
      if (node.config.autoscaling.provisioningDelayMs !== p.provisioningDelayMs) {
        return 'provisioning delay';
      }
      return null;
    case 'database':
      if (!sameDist(node.config.readTime, p.dbReadTime)) return 'read time';
      if (!sameDist(node.config.writeTime, p.dbWriteTime)) return 'write time';
      if (node.config.contentionAlpha !== p.dbContentionAlpha) return 'contention';
      if (node.config.failover.delayMs !== p.failoverDelayMs) return 'failover delay';
      return null;
    case 'cache':
      return sameDist(node.config.hitTime, p.cacheHitTime) ? null : 'hit time';
    case 'messageQueue':
      return sameDist(node.config.enqueueTime, p.enqueueTime) ? null : 'enqueue time';
    default:
      return null;
  }
}

/**
 * Challenge-specific checks on top of `validateDesign`. Every issue is an error: the API
 * refuses a submission that has any of them.
 */
export function validateChallengeDesign(design: Design, rules: ChallengeRules): Issue[] {
  const issues: Issue[] = [];
  const error = (code: string, message: string, ref: Pick<Issue, 'nodeId' | 'edgeId'> = {}) =>
    issues.push({ severity: 'error', code, message, ...ref });
  const allowed = new Set<NodeType>(['client', ...rules.allowedComponents]);

  const client = design.nodes.find((n) => n.type === 'client');
  if (client?.id !== CHALLENGE_CLIENT_ID) {
    error('CHALLENGE_CLIENT', `The client node must keep its id "${CHALLENGE_CLIENT_ID}".`);
  }
  const clientEdges = design.edges.filter((e) => e.source === CHALLENGE_CLIENT_ID);
  for (const edge of clientEdges) {
    if (!sameEdgeConfig(edge.config, rules.clientEdge)) {
      error('CHALLENGE_CLIENT_EDGE', 'The client’s outgoing edge settings are locked.', {
        edgeId: edge.id,
      });
    }
  }

  for (const node of design.nodes) {
    if (!allowed.has(node.type)) {
      error('COMPONENT_NOT_ALLOWED', `${node.name}: this challenge does not allow ${node.type}.`, {
        nodeId: node.id,
      });
      continue;
    }
    const field = physicsMismatch(node, rules.physics);
    if (field !== null) {
      error('PHYSICS_LOCKED', `${node.name}: ${field} is fixed by the challenge.`, {
        nodeId: node.id,
      });
    }
  }

  for (const edge of design.edges) {
    if (edge.source === CHALLENGE_CLIENT_ID) continue;
    if (edge.config.latencyMs !== rules.physics.edgeLatencyMs) {
      error('PHYSICS_LOCKED', 'Network latency is fixed by the challenge.', { edgeId: edge.id });
    }
    if (edge.config.callProbability !== 1) {
      error('PHYSICS_LOCKED', 'Every edge must carry all of its requests.', { edgeId: edge.id });
    }
  }

  // Every request must end at a database: no node may answer on its own.
  const out = new Map<string, typeof design.edges>();
  for (const e of design.edges) out.set(e.source, [...(out.get(e.source) ?? []), e]);
  if (!design.nodes.some((n) => n.type === 'database')) {
    error('NO_DATABASE', 'The design needs a database to store the data.');
  }
  for (const node of design.nodes) {
    const edges = out.get(node.id) ?? [];
    if (node.type === 'database') continue;
    if (edges.length === 0) {
      error('DEAD_END', `${node.name} answers requests without reaching a database.`, {
        nodeId: node.id,
      });
    } else if (node.type === 'service') {
      const covers = (kind: 'read' | 'write') =>
        edges.some((e) => e.config.appliesTo === 'all' || e.config.appliesTo === kind);
      if (!covers('read') || !covers('write')) {
        error('DEAD_END', `${node.name} must forward both reads and writes downstream.`, {
          nodeId: node.id,
        });
      }
    }
  }
  return issues;
}

export interface ChallengeCheck {
  name: 'p50Ms' | 'p99Ms' | 'maxErrorRate' | 'minSuccessRatio' | 'budgetPerHour' | 'queuesDrained';
  target: number;
  actual: number | null;
  pass: boolean;
}

/** Judges one finished run: every SLO, the budget, and (if required) drained queues. */
export function evaluateChallengeRun(
  summary: RunSummary,
  rules: Pick<ChallengeRules, 'requireDrainedQueues'>,
): { pass: boolean; checks: ChallengeCheck[] } {
  const checks: ChallengeCheck[] = (summary.slo?.results ?? []).map((r) => ({ ...r }));
  if (rules.requireDrainedQueues) {
    let left = 0;
    for (const n of summary.nodes) {
      if (n.queue) left += n.queue.backlogAtEnd + n.queue.deadLettered;
    }
    checks.push({ name: 'queuesDrained', target: 0, actual: left, pass: left === 0 });
  }
  return { pass: checks.every((c) => c.pass), checks };
}
