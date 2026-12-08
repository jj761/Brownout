import { describe, expect, it } from 'vitest';
import {
  NODE_TYPES,
  defaultConfig,
  defaultEdgeConfig,
  defaultScenario,
  designSchema,
  distSchema,
  edgeConfigSchema,
  nodeSchema,
  scenarioSchema,
} from '../src/index';
import { basicDesign, node } from './fixtures';

describe('schemas', () => {
  it.each(NODE_TYPES)('default %s config parses', (type) => {
    const n = { id: 'n1', name: 'n1', type, position: { x: 0, y: 0 }, config: defaultConfig(type) };
    expect(nodeSchema.safeParse(n).success).toBe(true);
  });

  it('defaults are fresh copies', () => {
    const a = defaultConfig('service');
    a.replicas = 99;
    expect(defaultConfig('service').replicas).toBe(2);
  });

  it('default edge config and scenario parse', () => {
    expect(edgeConfigSchema.safeParse(defaultEdgeConfig()).success).toBe(true);
    expect(scenarioSchema.safeParse(defaultScenario()).success).toBe(true);
  });

  it('a basic design parses', () => {
    expect(designSchema.safeParse(basicDesign()).success).toBe(true);
  });

  it('rejects unknown config keys', () => {
    const n = node('service', 's');
    (n.config as Record<string, unknown>).typo = 1;
    expect(nodeSchema.safeParse(n).success).toBe(false);
  });

  it('validates lognormal mean/p99', () => {
    expect(distSchema.safeParse({ kind: 'lognormal', meanMs: 5, p99Ms: 25 }).success).toBe(true);
    expect(distSchema.safeParse({ kind: 'lognormal', meanMs: 5, p99Ms: 5 }).success).toBe(false);
    expect(distSchema.safeParse({ kind: 'lognormal', meanMs: 1, p99Ms: 15 }).success).toBe(false);
  });

  it('enforces size limits', () => {
    const d = basicDesign();
    d.nodes = Array.from({ length: 61 }, (_, i) => node('service', `s${i}`));
    expect(designSchema.safeParse(d).success).toBe(false);
  });

  it('enforces warmup ≤ duration/2 and the 100k rps cap', () => {
    const s = defaultScenario();
    expect(scenarioSchema.safeParse({ ...s, warmupMs: 40_000 }).success).toBe(false);
    const fast = {
      ...s,
      traffic: { ...s.traffic, shape: { kind: 'steps', steps: [{ atMs: 0, rps: 100_001 }] } },
    };
    expect(scenarioSchema.safeParse(fast).success).toBe(false);
  });

  it('rejects unsorted steps and bad ramps', () => {
    const s = defaultScenario();
    const steps = {
      kind: 'steps',
      steps: [
        { atMs: 10, rps: 1 },
        { atMs: 5, rps: 2 },
      ],
    };
    expect(
      scenarioSchema.safeParse({ ...s, traffic: { ...s.traffic, shape: steps } }).success,
    ).toBe(false);
    const ramp = { kind: 'ramp', fromRps: 1, toRps: 2, startMs: 10, endMs: 10 };
    expect(scenarioSchema.safeParse({ ...s, traffic: { ...s.traffic, shape: ramp } }).success).toBe(
      false,
    );
  });
});
