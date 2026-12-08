import { DEFAULT_CONFIGS, defaultEdgeConfig, type NodeType } from '@brownout/shared';
import { describe, expect, it } from 'vitest';
import { EDGE_FIELDS, NODE_FIELDS, type FieldMeta } from '../src/editor/fieldMeta';
import { getPath } from '../src/editor/paths';

/** Dotted paths of every leaf (arrays count as leaves) in a config object. */
function leaves(obj: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) => {
    const path = prefix + k;
    return v !== null && typeof v === 'object' && !Array.isArray(v)
      ? leaves(v as Record<string, unknown>, `${path}.`)
      : [path];
  });
}

/** A leaf is editable if a field targets it or one of its parents (a dist field edits a whole object). */
function covered(leaf: string, fields: FieldMeta[]): boolean {
  return fields.some((f) => leaf === f.path || leaf.startsWith(`${f.path}.`));
}

function check(config: Record<string, unknown>, fields: FieldMeta[]) {
  const missing = leaves(config).filter((l) => !covered(l, fields));
  expect(missing, 'config keys without an inspector field').toEqual([]);
  const dangling = fields
    .filter((f) => !(f.kind === 'number' && f.optional))
    .filter((f) => getPath(config, f.path) === undefined)
    .map((f) => f.path);
  expect(dangling, 'fields that point at nothing in the default config').toEqual([]);
  const paths = fields.map((f) => f.path);
  expect(new Set(paths).size, 'duplicate field paths').toBe(paths.length);
}

describe('inspector field metadata', () => {
  for (const type of Object.keys(NODE_FIELDS) as NodeType[]) {
    it(`covers every ${type} config setting`, () => {
      check(DEFAULT_CONFIGS[type] as unknown as Record<string, unknown>, NODE_FIELDS[type]);
    });
  }

  it('covers every edge config setting', () => {
    check(defaultEdgeConfig() as unknown as Record<string, unknown>, EDGE_FIELDS);
  });

  it('has help text and a label on every field', () => {
    for (const f of [...Object.values(NODE_FIELDS).flat(), ...EDGE_FIELDS]) {
      expect(f.label.length, f.path).toBeGreaterThan(0);
      expect(f.help.length, f.path).toBeGreaterThan(10);
    }
  });
});
