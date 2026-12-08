// Compact construction of designs in code (presets, challenges, tests).
import { CLIENT_EDGE_TIMEOUT_MS, defaultConfig, defaultEdgeConfig } from './defaults';
import type { Design, DesignNode, Edge, EdgeConfig, NodeConfigOf, NodeType } from './design';

export type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Recursively overlays `patch` on a copy of `base` (arrays are replaced, not merged). */
export function deepMerge<T>(base: T, patch: DeepPartial<T> | undefined): T {
  if (patch === undefined) return structuredClone(base);
  const out = structuredClone(base) as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    if (v === undefined) continue;
    const cur = out[k];
    out[k] = isPlainObject(cur) && isPlainObject(v) ? deepMerge(cur, v) : structuredClone(v);
  }
  return out as T;
}

export class DesignBuilder {
  private readonly nodes: DesignNode[] = [];
  private readonly edges: Edge[] = [];

  constructor(private readonly title: string) {}

  /** Adds a node; ids double as names unless `name` is given. Auto-laid out left to right. */
  add<T extends NodeType>(
    type: T,
    id: string,
    config?: DeepPartial<NodeConfigOf<T>>,
    opts: { name?: string; x?: number; y?: number } = {},
  ): this {
    const i = this.nodes.length;
    this.nodes.push({
      id,
      name: opts.name ?? id,
      type,
      position: { x: opts.x ?? 80 + i * 240, y: opts.y ?? 200 },
      config: deepMerge<NodeConfigOf<T>>(defaultConfig(type), config),
    } as DesignNode);
    return this;
  }

  /** Connects source → target. Edge id defaults to `source-target`. */
  connect(source: string, target: string, config?: DeepPartial<EdgeConfig>, id?: string): this {
    const src = this.nodes.find((n) => n.id === source);
    const base = defaultEdgeConfig();
    if (src?.type === 'client') base.timeoutMs = CLIENT_EDGE_TIMEOUT_MS;
    this.edges.push({
      id: id ?? `${source}-${target}`,
      source,
      target,
      config: deepMerge<EdgeConfig>(base, config),
    });
    return this;
  }

  build(): Design {
    return {
      schemaVersion: 1,
      meta: { title: this.title },
      nodes: structuredClone(this.nodes),
      edges: structuredClone(this.edges),
    };
  }
}
