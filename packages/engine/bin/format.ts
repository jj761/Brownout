import type { RunSummary } from '@brownout/shared';

const int = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
export const fmtInt = (n: number) => int.format(n);
export const fmtMs = (v: number | null) =>
  v === null ? '–' : v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2);
export const fmtPct = (v: number | null) => (v === null ? '–' : `${(v * 100).toFixed(2)}%`);

function table(rows: string[][]): string {
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((r) => r[i]!.length)));
  return rows
    .map((r) =>
      r.map((c, i) => (i === 0 ? c.padEnd(widths[i]!) : c.padStart(widths[i]!))).join('  '),
    )
    .join('\n');
}

export function formatSummary(s: RunSummary, wallMs: number): string {
  const evps = s.eventsProcessed / (wallMs / 1000);
  const lines = [
    `Brownout run  seed=${s.seed}  duration=${(s.durationMs / 1000).toFixed(1)}s (warmup ${(s.warmupMs / 1000).toFixed(1)}s)`,
    `Engine    ${fmtInt(s.eventsProcessed)} events in ${(wallMs / 1000).toFixed(2)}s (${(evps / 1e6).toFixed(2)}M events/s)`,
    `Roots     sent ${fmtInt(s.roots.sent)}  ok ${fmtInt(s.roots.ok)}  failed ${fmtInt(s.roots.failed)}  unfinished ${fmtInt(s.roots.unfinished)}`,
    `Success   ratio ${fmtPct(s.successRatio)}  error rate ${fmtPct(s.errorRate)}  goodput ${s.goodputRps.toFixed(1)} rps`,
    `Latency   p50 ${fmtMs(s.latency.p50)}  p90 ${fmtMs(s.latency.p90)}  p99 ${fmtMs(s.latency.p99)}  p99.9 ${fmtMs(s.latency.p999)}  max ${fmtMs(s.latency.max)}  mean ${fmtMs(s.latency.mean)}  (ms)`,
    `Cost      $${s.costPerHour.toFixed(4)}/hour`,
  ];
  const failures = Object.entries(s.failuresByStatus).filter(([, n]) => n > 0);
  if (failures.length > 0) {
    lines.push(`Failures  ${failures.map(([k, n]) => `${k} ${fmtInt(n)}`).join('  ')}`);
  }
  if (s.lateResponses || s.expiredDropped) {
    lines.push(
      `Waste     late responses ${fmtInt(s.lateResponses)}  deadline-expired ${fmtInt(s.expiredDropped)}`,
    );
  }
  if (s.slo) {
    const r = s.slo.results.map(
      (x) =>
        `${x.pass ? '✓' : '✗'} ${x.name} ${x.actual === null ? '–' : +x.actual.toFixed(4)} (target ${x.target})`,
    );
    lines.push(`SLOs      ${s.slo.pass ? 'PASS' : 'FAIL'}  ${r.join('  ')}`);
  }
  lines.push(
    '',
    table([
      [
        'node',
        'type',
        'arrivals',
        'ok',
        'failed',
        'rejected',
        'util avg',
        'util max',
        'peak queue',
        'L',
        'W (ms)',
      ],
      ...s.nodes
        .filter((n) => n.type !== 'client')
        .map((n) => [
          n.name,
          n.type,
          fmtInt(n.arrivals),
          fmtInt(n.ok),
          fmtInt(n.failed),
          fmtInt(n.rejected),
          fmtPct(n.avgUtilization),
          fmtPct(n.maxUtilization),
          fmtInt(n.peakQueue),
          n.avgInSystem.toFixed(2),
          fmtMs(n.meanLatencyMs),
        ]),
    ]),
  );
  return lines.join('\n');
}
