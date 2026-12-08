import { z } from 'zod';
import { idSchema } from './design';
import { maxRate } from './traffic';

/** Cap on the peak total request rate of any traffic shape. */
export const MAX_TOTAL_RPS = 100_000;

const rps = z.number().min(0).max(MAX_TOTAL_RPS);
const ms = z.number().min(0).max(600_000);

export const trafficShapeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('constant'), rps }),
  z
    .strictObject({ kind: z.literal('ramp'), fromRps: rps, toRps: rps, startMs: ms, endMs: ms })
    .refine((s) => s.endMs > s.startMs, {
      message: 'endMs must be after startMs',
      path: ['endMs'],
    }),
  z.strictObject({
    kind: z.literal('spike'),
    baseRps: rps,
    peakRps: rps,
    startMs: ms,
    /** Linear ramp up to the peak, and the same ramp back down after the hold. */
    rampMs: ms,
    holdMs: ms,
  }),
  z.strictObject({
    kind: z.literal('steps'),
    steps: z
      .array(z.strictObject({ atMs: ms, rps }))
      .min(1)
      .max(50)
      .refine((s) => s.every((step, i) => i === 0 || step.atMs > s[i - 1]!.atMs), {
        message: 'steps must be sorted by atMs with no duplicates',
      }),
  }),
  z
    .strictObject({ kind: z.literal('diurnal'), minRps: rps, maxRps: rps, periodMs: ms })
    .refine((s) => s.periodMs > 0, { message: 'periodMs must be positive', path: ['periodMs'] })
    .refine((s) => s.maxRps >= s.minRps, { message: 'maxRps must be ≥ minRps', path: ['maxRps'] }),
]);
export type TrafficShape = z.infer<typeof trafficShapeSchema>;

export const replicaRefSchema = z.union([z.number().int().min(0).max(1000), z.literal('all')]);

export const faultSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('crash'), nodeId: idSchema, replica: replicaRefSchema }),
  z.strictObject({ kind: z.literal('hang'), nodeId: idSchema, replica: replicaRefSchema }),
  z.strictObject({
    kind: z.literal('slow'),
    nodeId: idSchema,
    replica: replicaRefSchema,
    multiplier: z.number().min(1).max(100),
  }),
  z.strictObject({
    kind: z.literal('errorRate'),
    nodeId: idSchema,
    fraction: z.number().min(0).max(1),
  }),
  z.strictObject({ kind: z.literal('partition'), edgeId: idSchema }),
  z.strictObject({
    kind: z.literal('zoneOutage'),
    zone: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  }),
]);
export type Fault = z.infer<typeof faultSchema>;

export const scheduledFaultSchema = z.strictObject({
  atMs: ms,
  /** Omitted = until the end of the run. */
  durationMs: z.number().positive().max(600_000).optional(),
  fault: faultSchema,
});
export type ScheduledFault = z.infer<typeof scheduledFaultSchema>;

export const slosSchema = z.strictObject({
  p50Ms: z.number().positive().optional(),
  p99Ms: z.number().positive().optional(),
  maxErrorRate: z.number().min(0).max(1).optional(),
  minSuccessRatio: z.number().min(0).max(1).optional(),
});
export type Slos = z.infer<typeof slosSchema>;

export const scenarioSchema = z
  .strictObject({
    durationMs: z.number().int().min(1000).max(600_000),
    /** Excluded from SLO and summary statistics. */
    warmupMs: z.number().int().min(0),
    traffic: z.strictObject({
      shape: trafficShapeSchema,
      readRatio: z.number().min(0).max(1),
      keyspace: z.strictObject({
        size: z.number().int().min(1).max(1_000_000),
        zipfExponent: z.number().min(0).max(2),
      }),
    }),
    faults: z.array(scheduledFaultSchema).max(100),
    slos: slosSchema.optional(),
    budgetPerHour: z.number().positive().optional(),
  })
  .superRefine((s, ctx) => {
    if (s.warmupMs > s.durationMs / 2) {
      ctx.addIssue({
        code: 'custom',
        message: 'warmupMs must be at most half of durationMs',
        path: ['warmupMs'],
      });
    }
    if (maxRate(s.traffic.shape) > MAX_TOTAL_RPS) {
      ctx.addIssue({
        code: 'custom',
        message: `peak traffic must be at most ${MAX_TOTAL_RPS} rps`,
        path: ['traffic', 'shape'],
      });
    }
  });
export type Scenario = z.infer<typeof scenarioSchema>;
