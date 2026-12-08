import { WORKER_CAPS, type Design, type DesignNode } from './design';
import type { Scenario } from './scenario';

export type IssueSeverity = 'error' | 'warning';

export interface Issue {
  severity: IssueSeverity;
  code: string;
  message: string;
  nodeId?: string;
  edgeId?: string;
}

/** Node types that pass every call to exactly one downstream node. */
const SINGLE_OUT_TYPES = new Set<DesignNode['type']>([
  'cache',
  'rateLimiter',
  'circuitBreaker',
  'messageQueue',
]);

/** Number of addressable replicas of a node (for fault references). */
export function replicaCount(node: DesignNode): number {
  switch (node.type) {
    case 'service':
      return node.config.autoscaling.enabled
        ? Math.max(node.config.replicas, node.config.autoscaling.max)
        : node.config.replicas;
    case 'database':
      return 1 + node.config.readReplicas;
    default:
      return 1;
  }
}

/**
 * Graph-level validation. Input must already satisfy `designSchema`
 * (and `scenarioSchema` if given). Errors block simulation; warnings are advice.
 */
export function validateDesign(design: Design, scenario?: Scenario): Issue[] {
  const issues: Issue[] = [];
  const error = (code: string, message: string, ref: Pick<Issue, 'nodeId' | 'edgeId'> = {}) =>
    issues.push({ severity: 'error', code, message, ...ref });
  const warn = (code: string, message: string, ref: Pick<Issue, 'nodeId' | 'edgeId'> = {}) =>
    issues.push({ severity: 'warning', code, message, ...ref });

  // --- ids ------------------------------------------------------------------
  const nodes = new Map<string, DesignNode>();
  for (const n of design.nodes) {
    if (nodes.has(n.id))
      error('DUPLICATE_NODE_ID', `Duplicate node id "${n.id}"`, { nodeId: n.id });
    else nodes.set(n.id, n);
  }
  const edgeIds = new Set<string>();
  for (const e of design.edges) {
    if (edgeIds.has(e.id))
      error('DUPLICATE_EDGE_ID', `Duplicate edge id "${e.id}"`, { edgeId: e.id });
    edgeIds.add(e.id);
  }

  // --- edges ----------------------------------------------------------------
  const out = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  for (const id of nodes.keys()) {
    out.set(id, []);
    incoming.set(id, []);
  }
  const pairs = new Set<string>();
  for (const e of design.edges) {
    if (!nodes.has(e.source) || !nodes.has(e.target)) {
      error('EDGE_UNKNOWN_NODE', 'Connection points at a component that does not exist', {
        edgeId: e.id,
      });
      continue;
    }
    if (e.source === e.target) {
      error('SELF_LOOP', 'A component cannot call itself', { edgeId: e.id, nodeId: e.source });
      continue;
    }
    const pair = `${e.source}->${e.target}`;
    if (pairs.has(pair)) {
      error('DUPLICATE_EDGE', 'Two connections join the same pair of components', {
        edgeId: e.id,
      });
      continue;
    }
    pairs.add(pair);
    out.get(e.source)!.push(e.target);
    incoming.get(e.target)!.push(e.source);
  }

  // --- client ---------------------------------------------------------------
  const clients = design.nodes.filter((n) => n.type === 'client');
  if (clients.length !== 1) {
    error('CLIENT_COUNT', `A design needs exactly one client (found ${clients.length})`);
  }
  for (const c of clients) {
    const outs = out.get(c.id)?.length ?? 0;
    if (outs !== 1) {
      error('CLIENT_OUT_EDGES', 'The client must have exactly one outgoing connection', {
        nodeId: c.id,
      });
    }
    if ((incoming.get(c.id)?.length ?? 0) > 0) {
      error('CLIENT_INCOMING', 'Nothing may call the client', { nodeId: c.id });
    }
  }

  // --- per-type structure and config ---------------------------------------
  for (const n of design.nodes) {
    const outs = out.get(n.id)?.length ?? 0;
    if (n.type === 'database' && outs > 0) {
      error('DATABASE_OUTGOING', 'A database cannot call other components', { nodeId: n.id });
    }
    if (SINGLE_OUT_TYPES.has(n.type) && outs !== 1) {
      const what = n.type === 'cache' ? 'its origin' : 'its downstream';
      error('SINGLE_OUT_REQUIRED', `${n.name} needs exactly one outgoing connection (${what})`, {
        nodeId: n.id,
      });
    }
    if (n.type === 'loadBalancer' && outs < 1) {
      error('LB_NO_TARGETS', `${n.name} has no targets`, { nodeId: n.id });
    }
    if (n.type === 'service' || n.type === 'database') {
      const cap = WORKER_CAPS[n.type][n.config.instanceType];
      if (n.config.workers > cap) {
        error(
          'WORKER_CAP',
          `${n.name}: ${n.config.workers} workers exceeds the ${n.config.instanceType} cap of ${cap}`,
          { nodeId: n.id },
        );
      }
    }
    if (n.type === 'service' && n.config.autoscaling.enabled) {
      const a = n.config.autoscaling;
      if (a.min > a.max) {
        error('AUTOSCALE_RANGE', `${n.name}: autoscaling min exceeds max`, { nodeId: n.id });
      }
    }
  }

  // --- acyclic (Kahn) -------------------------------------------------------
  const indegree = new Map<string, number>();
  for (const [id, ins] of incoming) indegree.set(id, ins.length);
  const ready = [...indegree].filter(([, d]) => d === 0).map(([id]) => id);
  let visited = 0;
  while (ready.length > 0) {
    const id = ready.pop()!;
    visited++;
    for (const t of out.get(id)!) {
      const d = indegree.get(t)! - 1;
      indegree.set(t, d);
      if (d === 0) ready.push(t);
    }
  }
  if (visited < nodes.size) {
    const inCycle = [...indegree].filter(([, d]) => d > 0).map(([id]) => id);
    for (const id of inCycle) {
      error('CYCLE', 'This component is part of a call cycle', { nodeId: id });
    }
  }

  // --- warnings -------------------------------------------------------------
  const client = clients[0];
  if (client) {
    const reachable = new Set<string>([client.id]);
    const stack = [client.id];
    while (stack.length > 0) {
      for (const t of out.get(stack.pop()!) ?? []) {
        if (!reachable.has(t)) {
          reachable.add(t);
          stack.push(t);
        }
      }
    }
    for (const n of design.nodes) {
      if (!reachable.has(n.id)) {
        warn('UNREACHABLE', `${n.name} is not reachable from the client`, { nodeId: n.id });
      }
    }
  }
  for (const e of design.edges) {
    const target = nodes.get(e.target);
    const source = nodes.get(e.source);
    if (
      target?.type === 'service' &&
      target.config.replicas > 1 &&
      source?.type !== 'loadBalancer'
    ) {
      warn(
        'MULTI_REPLICA_NO_LB',
        `${target.name} has several replicas but is not behind a load balancer (no health checks)`,
        { edgeId: e.id, nodeId: target.id },
      );
    }
    if (e.config.retry.maxAttempts > 1 && e.config.retry.backoff === 'none') {
      warn('RETRY_STORM_RISK', 'Retries without backoff risk a retry storm', { edgeId: e.id });
    }
  }

  // --- scenario fault references -------------------------------------------
  if (scenario) {
    scenario.faults.forEach((sf, i) => {
      const f = sf.fault;
      const where = `Scheduled fault #${i + 1}`;
      if (sf.atMs >= scenario.durationMs) {
        warn('FAULT_AFTER_END', `${where} starts after the run ends`);
      }
      if (f.kind === 'partition') {
        if (!edgeIds.has(f.edgeId)) {
          error('FAULT_UNKNOWN_EDGE', `${where} targets a connection that does not exist`);
        }
        return;
      }
      if (f.kind === 'zoneOutage') return;
      const node = nodes.get(f.nodeId);
      if (!node) {
        error('FAULT_UNKNOWN_NODE', `${where} targets a component that does not exist`);
        return;
      }
      if ('replica' in f && f.replica !== 'all' && f.replica >= replicaCount(node)) {
        error('FAULT_REPLICA_RANGE', `${where}: ${node.name} has no replica ${f.replica}`, {
          nodeId: node.id,
        });
      }
    });
  }

  return issues;
}

export function hasErrors(issues: readonly Issue[]): boolean {
  return issues.some((i) => i.severity === 'error');
}
