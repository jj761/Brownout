import type { NodeType, Status } from './design';

/** Latency figures in ms; null when there were no successful roots. */
export interface LatencyStats {
  p50: number | null;
  p90: number | null;
  p99: number | null;
  p999: number | null;
  max: number | null;
  mean: number | null;
}

export interface NodeSummary {
  id: string;
  name: string;
  type: NodeType;
  // Whole-run counts (conservation: arrivals = ok + failed + rejected + aborted + inSystemAtEnd).
  arrivals: number;
  ok: number;
  failed: number;
  rejected: number;
  aborted: number;
  inSystemAtEnd: number;
  peakQueue: number;
  // Post-warmup statistics.
  avgUtilization: number;
  maxUtilization: number;
  /** Time-average number of calls queued or in flight (Little's L). */
  avgInSystem: number;
  /** Post-warmup arrival rate in calls/ms (Little's λ). */
  arrivalRatePerMs: number;
  /** Mean local latency of calls that arrived after warmup and completed (Little's W). */
  meanLatencyMs: number | null;
  /** Fraction of accepted calls that had to wait in the queue (Erlang C). */
  waitProbability: number | null;
  /** Fraction of arrivals rejected (queue full or replica down). */
  rejectRatio: number | null;
  /** Cache only: post-warmup read hit ratio. */
  hitRatio?: number | null;
  /** Message queue only. */
  queue?: QueueSummary;
}

export interface QueueSummary {
  backlogAtEnd: number;
  peakBacklog: number;
  /** Messages the consumer acknowledged OK. */
  delivered: number;
  deadLettered: number;
  /** Largest enqueue-to-successful-delivery age seen (ms). */
  maxMessageAgeMs: number | null;
}

export interface SloResult {
  name: 'p50Ms' | 'p99Ms' | 'maxErrorRate' | 'minSuccessRatio' | 'budgetPerHour';
  target: number;
  actual: number | null;
  pass: boolean;
}

export interface TimelinePoint {
  /** End of the 1 s window, in ms. */
  t: number;
  successRps: number;
  errorRps: number;
  p50: number | null;
  p99: number | null;
  costPerHour: number;
}

export interface RunSummary {
  durationMs: number;
  warmupMs: number;
  seed: string;
  /** Sim time this summary was taken at (= durationMs when final). */
  simTimeMs: number;
  final: boolean;
  roots: { sent: number; ok: number; failed: number; unfinished: number };
  failuresByStatus: Record<Exclude<Status, 'OK'>, number>;
  /** ok / sent, over roots sent after warmup (unfinished roots count against it). */
  successRatio: number | null;
  /** failed / (ok + failed), over roots sent after warmup. */
  errorRate: number | null;
  /** Successful roots sent after warmup. */
  latency: LatencyStats;
  goodputRps: number;
  nodes: NodeSummary[];
  costPerHour: number;
  slo?: { results: SloResult[]; pass: boolean };
  lateResponses: number;
  expiredDropped: number;
  retriesTotal: number;
  eventsProcessed: number;
  timeline: TimelinePoint[];
}
