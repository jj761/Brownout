import {
  CLIENT_EDGE_TIMEOUT_MS,
  defaultEdgeConfig,
  defaultScenario,
  makeNode,
  type Design,
  type DesignNode,
  type Edge,
  type NodeType,
} from '../src/index';

export function node(type: NodeType, id: string, patch: Record<string, unknown> = {}): DesignNode {
  const n = makeNode(type, id, id);
  Object.assign(n.config, patch);
  return n;
}

export function edge(source: string, target: string, id = `${source}-${target}`): Edge {
  const config = defaultEdgeConfig();
  if (source === 'client') config.timeoutMs = CLIENT_EDGE_TIMEOUT_MS;
  return { id, source, target, config };
}

export function design(nodes: DesignNode[], edges: Edge[]): Design {
  return { schemaVersion: 1, meta: { title: 'Test design' }, nodes, edges };
}

/** client -> lb -> svc -> db */
export function basicDesign(): Design {
  return design(
    [
      node('client', 'client'),
      node('loadBalancer', 'lb'),
      node('service', 'svc'),
      node('database', 'db'),
    ],
    [edge('client', 'lb'), edge('lb', 'svc'), edge('svc', 'db')],
  );
}

export { defaultScenario };
