import { describe, expect, it } from 'vitest';
import { defaultScenario, hasErrors, validateDesign, type Design, type Issue } from '../src/index';
import { basicDesign, design, edge, node } from './fixtures';

const codes = (issues: Issue[], severity: Issue['severity'] = 'error') =>
  issues.filter((i) => i.severity === severity).map((i) => i.code);

describe('validateDesign', () => {
  it('accepts a basic design with no issues', () => {
    expect(validateDesign(basicDesign())).toEqual([]);
  });

  it('requires exactly one client', () => {
    const none = design([node('service', 's')], []);
    expect(codes(validateDesign(none))).toContain('CLIENT_COUNT');
    const two = design(
      [node('client', 'client'), node('client', 'c2'), node('service', 's')],
      [edge('client', 's'), edge('c2', 's')],
    );
    expect(codes(validateDesign(two))).toContain('CLIENT_COUNT');
  });

  it('requires exactly one client edge and no incoming client edges', () => {
    const d = design([node('client', 'client'), node('service', 's', { replicas: 1 })], []);
    expect(codes(validateDesign(d))).toContain('CLIENT_OUT_EDGES');
    const into = design(
      [
        node('client', 'client'),
        node('service', 's', { replicas: 1 }),
        node('service', 't', { replicas: 1 }),
      ],
      [edge('client', 's'), edge('t', 'client')],
    );
    expect(codes(validateDesign(into))).toContain('CLIENT_INCOMING');
  });

  it('rejects cycles, self-loops, duplicates and dangling edges', () => {
    const cyc = design(
      [
        node('client', 'client'),
        node('service', 'a', { replicas: 1 }),
        node('service', 'b', { replicas: 1 }),
      ],
      [edge('client', 'a'), edge('a', 'b'), edge('b', 'a')],
    );
    expect(codes(validateDesign(cyc))).toContain('CYCLE');
    const self = design(
      [node('client', 'client'), node('service', 'a', { replicas: 1 })],
      [edge('client', 'a'), edge('a', 'a')],
    );
    expect(codes(validateDesign(self))).toContain('SELF_LOOP');
    const dup = basicDesign();
    dup.edges.push(edge('svc', 'db', 'dup'));
    expect(codes(validateDesign(dup))).toContain('DUPLICATE_EDGE');
    const dangling = basicDesign();
    dangling.edges.push(edge('svc', 'ghost'));
    expect(codes(validateDesign(dangling))).toContain('EDGE_UNKNOWN_NODE');
  });

  it('enforces per-type out-degree rules', () => {
    const d: Design = basicDesign();
    d.edges.push(edge('db', 'svc', 'back'));
    expect(codes(validateDesign(d))).toContain('DATABASE_OUTGOING');

    const cache = design([node('client', 'client'), node('cache', 'c')], [edge('client', 'c')]);
    expect(codes(validateDesign(cache))).toContain('SINGLE_OUT_REQUIRED');

    const lb = design(
      [node('client', 'client'), node('loadBalancer', 'lb')],
      [edge('client', 'lb')],
    );
    expect(codes(validateDesign(lb))).toContain('LB_NO_TARGETS');
  });

  it('enforces worker caps and autoscaling range', () => {
    const d = basicDesign();
    const svc = d.nodes.find((n) => n.id === 'svc')!;
    if (svc.type !== 'service') throw new Error('fixture');
    svc.config.workers = 17;
    expect(codes(validateDesign(d))).toContain('WORKER_CAP');
    svc.config.instanceType = 'medium';
    expect(codes(validateDesign(d))).not.toContain('WORKER_CAP');
    svc.config.autoscaling = { ...svc.config.autoscaling, enabled: true, min: 5, max: 3 };
    expect(codes(validateDesign(d))).toContain('AUTOSCALE_RANGE');
  });

  it('warns about unreachable nodes, missing LB and retry storms', () => {
    const d = design(
      [node('client', 'client'), node('service', 's'), node('service', 'island', { replicas: 1 })],
      [edge('client', 's')],
    );
    d.edges[0]!.config.retry = { ...d.edges[0]!.config.retry, maxAttempts: 3, backoff: 'none' };
    const issues = validateDesign(d);
    expect(hasErrors(issues)).toBe(false);
    expect(codes(issues, 'warning')).toEqual(
      expect.arrayContaining(['UNREACHABLE', 'MULTI_REPLICA_NO_LB', 'RETRY_STORM_RISK']),
    );
  });

  it('checks fault references against the design', () => {
    const s = defaultScenario();
    s.faults = [
      { atMs: 1000, fault: { kind: 'crash', nodeId: 'svc', replica: 1 } },
      { atMs: 1000, fault: { kind: 'crash', nodeId: 'svc', replica: 2 } },
      { atMs: 1000, fault: { kind: 'hang', nodeId: 'ghost', replica: 'all' } },
      { atMs: 1000, fault: { kind: 'partition', edgeId: 'nope' } },
      { atMs: 1000, fault: { kind: 'zoneOutage', zone: 2 } },
    ];
    const c = codes(validateDesign(basicDesign(), s));
    expect(c.filter((x) => x === 'FAULT_REPLICA_RANGE')).toHaveLength(1);
    expect(c).toContain('FAULT_UNKNOWN_NODE');
    expect(c).toContain('FAULT_UNKNOWN_EDGE');
  });
});
