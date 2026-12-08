import { CLIENT_EDGE_TIMEOUT_MS, defaultScenario, type Scenario } from '@brownout/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { editor, emptyDesign, HISTORY_LIMIT, uniqueName } from '../src/stores/editorStore';

const at = { x: 0, y: 0 };

beforeEach(() => {
  editor().load({ design: emptyDesign(), scenario: defaultScenario() }, { seed: 's' });
});

/** client → lb → service, returning their ids. */
function chain() {
  const client = editor().addNode('client', at);
  const lb = editor().addNode('loadBalancer', at);
  const svc = editor().addNode('service', at);
  const e1 = editor().connect(client, lb)!;
  const e2 = editor().connect(lb, svc)!;
  return { client, lb, svc, e1, e2 };
}

describe('editorStore', () => {
  it('gives new nodes unique names and the client a fixed id', () => {
    const client = editor().addNode('client', at);
    expect(client).toBe('client');
    editor().addNode('service', at);
    editor().addNode('service', at);
    editor().addNode('service', at);
    const names = editor().design.nodes.map((n) => n.name);
    expect(new Set(names).size).toBe(names.length);
    expect(uniqueName(editor().design, 'service')).toMatch(/-4$/);
  });

  it('rejects self-loops, duplicate edges and edges into the client', () => {
    const { client, lb, svc } = chain();
    expect(editor().connect(svc, svc)).toBeNull();
    expect(editor().connect(lb, svc)).toBeNull();
    expect(editor().connect(svc, client)).toBeNull();
    expect(editor().design.edges).toHaveLength(2);
  });

  it('gives the client edge the client timeout', () => {
    const { e1, e2 } = chain();
    const edges = editor().design.edges;
    expect(edges.find((e) => e.id === e1)!.config.timeoutMs).toBe(CLIENT_EDGE_TIMEOUT_MS);
    expect(edges.find((e) => e.id === e2)!.config.timeoutMs).not.toBe(CLIENT_EDGE_TIMEOUT_MS);
  });

  it('deleting a node removes its edges and the faults that refer to it', () => {
    const { lb, svc, e1, e2 } = chain();
    const scenario: Scenario = {
      ...editor().scenario,
      faults: [
        { atMs: 1000, fault: { kind: 'crash', nodeId: svc, replica: 'all' } },
        { atMs: 2000, fault: { kind: 'partition', edgeId: e2 } },
        { atMs: 3000, fault: { kind: 'partition', edgeId: e1 } },
        { atMs: 4000, fault: { kind: 'zoneOutage', zone: 0 } },
      ],
    };
    editor().setScenario(scenario);
    editor().select({ kind: 'node', id: svc });
    editor().removeSelection();

    const s = editor();
    expect(s.design.nodes.map((n) => n.id)).not.toContain(svc);
    expect(s.design.edges.map((e) => e.id)).toEqual([e1]);
    expect(s.scenario.faults.map((f) => f.atMs)).toEqual([3000, 4000]);
    expect(s.selection).toBeNull();
    expect(s.design.nodes.map((n) => n.id)).toContain(lb);
  });

  it('undo and redo walk the history and reset the run', () => {
    const { svc } = chain();
    const before = editor().design;
    const sim0 = editor().simRevision;
    editor().remove([svc], []);
    expect(editor().design.nodes).toHaveLength(2);

    editor().undo();
    expect(editor().design).toEqual(before);
    expect(editor().simRevision).toBeGreaterThan(sim0);

    editor().redo();
    expect(editor().design.nodes).toHaveLength(2);
    expect(editor().future).toHaveLength(0);
  });

  it('a new edit clears the redo stack', () => {
    chain();
    editor().undo();
    expect(editor().future).toHaveLength(1);
    editor().addNode('cache', at);
    expect(editor().future).toHaveLength(0);
  });

  it('coalesces edits with the same key into one undo step', () => {
    const svc = editor().addNode('service', at);
    const node = editor().design.nodes.find((n) => n.id === svc)!;
    const depth = editor().past.length;
    for (const name of ['a', 'ab', 'abc']) editor().updateNode({ ...node, name }, `name:${svc}`);
    expect(editor().past.length).toBe(depth + 1);
    editor().undo();
    expect(editor().design.nodes.find((n) => n.id === svc)!.name).toBe(node.name);
  });

  it('renames do not reset the run but config changes do', () => {
    const svc = editor().addNode('service', at);
    const node = editor().design.nodes.find((n) => n.id === svc)!;
    if (node.type !== 'service') throw new Error('expected a service');
    const sim0 = editor().simRevision;
    editor().updateNode({ ...node, name: 'renamed' });
    expect(editor().simRevision).toBe(sim0);
    editor().updateNode({
      ...node,
      config: { ...node.config, replicas: node.config.replicas + 1 },
    });
    expect(editor().simRevision).toBe(sim0 + 1);
  });

  it('a drag is one undo step and does not reset the run', () => {
    const svc = editor().addNode('service', at);
    const depth = editor().past.length;
    const sim0 = editor().simRevision;
    for (let i = 1; i <= 5; i++) editor().moveNodes([{ id: svc, x: i * 10, y: 0 }], true);
    editor().moveNodes([{ id: svc, x: 60, y: 0 }], false);
    expect(editor().past.length).toBe(depth + 1);
    expect(editor().simRevision).toBe(sim0);
    editor().undo();
    expect(editor().design.nodes[0]!.position).toEqual(at);
  });

  it(`keeps at most ${HISTORY_LIMIT} undo steps`, () => {
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) editor().addNode('service', at);
    expect(editor().past.length).toBe(HISTORY_LIMIT);
  });
});
