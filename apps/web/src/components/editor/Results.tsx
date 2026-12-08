// Results card: the run summary with SLO badges and cost.
import type { RunSummary, SloResult } from '@brownout/shared';
import { CheckCircle2, XCircle } from 'lucide-react';
import { useRunStore } from '../../stores/runStore';
import { compact, fmtMs } from '../ui/ui';

const SLO_NAMES: Record<SloResult['name'], string> = {
  p50Ms: 'p50 latency',
  p99Ms: 'p99 latency',
  maxErrorRate: 'Error rate',
  minSuccessRatio: 'Success ratio',
  budgetPerHour: 'Cost',
};

function sloValue(r: SloResult, v: number | null): string {
  if (v === null) return '–';
  if (r.name === 'p50Ms' || r.name === 'p99Ms') return fmtMs(v);
  if (r.name === 'budgetPerHour') return `$${v.toFixed(2)}/h`;
  return `${(v * 100).toFixed(2)}%`;
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-zinc-800 px-3 py-2">
      <div className="text-[11px] text-zinc-500">{label}</div>
      <div className={`font-mono text-base tabular-nums ${tone ?? 'text-zinc-100'}`}>{value}</div>
    </div>
  );
}

const pct = (v: number | null) => (v === null ? '–' : `${(v * 100).toFixed(2)}%`);

export function Results() {
  const summary = useRunStore((s) => s.summary);
  const status = useRunStore((s) => s.status);
  if (summary === null) {
    return (
      <p className="p-3 text-sm text-zinc-500">
        {status === 'idle'
          ? 'Press Play to run the scenario.'
          : 'Results appear when the run reaches its end.'}
      </p>
    );
  }
  return <SummaryView s={summary} />;
}

function SummaryView({ s }: { s: RunSummary }) {
  const fails = Object.entries(s.failuresByStatus).filter(([, n]) => n > 0);
  return (
    <div className="h-full space-y-3 overflow-y-auto p-3" data-testid="results">
      {s.slo && (
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${s.slo.pass ? 'bg-emerald-950 text-emerald-300' : 'bg-red-950 text-red-300'}`}
          >
            {s.slo.pass ? (
              <CheckCircle2 className="size-3.5" aria-hidden />
            ) : (
              <XCircle className="size-3.5" aria-hidden />
            )}
            {s.slo.pass ? 'All objectives met' : 'Objectives missed'}
          </span>
          {s.slo.results.map((r) => (
            <span
              key={r.name}
              className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${r.pass ? 'border-emerald-900 text-emerald-300' : 'border-red-900 text-red-300'}`}
            >
              {r.pass ? (
                <CheckCircle2 className="size-3" aria-label="pass" />
              ) : (
                <XCircle className="size-3" aria-label="fail" />
              )}
              {SLO_NAMES[r.name]} {sloValue(r, r.actual)} (target {sloValue(r, r.target)})
            </span>
          ))}
        </div>
      )}
      <div className="grid grid-cols-4 gap-2 xl:grid-cols-8">
        <Stat
          label="Success ratio"
          value={pct(s.successRatio)}
          tone={
            s.successRatio !== null && s.successRatio < 0.99 ? 'text-red-300' : 'text-emerald-300'
          }
        />
        <Stat label="Error rate" value={pct(s.errorRate)} />
        <Stat label="p50" value={fmtMs(s.latency.p50)} />
        <Stat label="p99" value={fmtMs(s.latency.p99)} />
        <Stat label="p99.9" value={fmtMs(s.latency.p999)} />
        <Stat label="Goodput" value={`${compact(s.goodputRps)}/s`} />
        <Stat label="Cost" value={`$${s.costPerHour.toFixed(2)}/h`} />
        <Stat label="Retries" value={compact(s.retriesTotal)} />
      </div>
      <p className="text-xs text-zinc-500">
        After warmup: {s.roots.sent.toLocaleString()} sent · {s.roots.ok.toLocaleString()} ok ·{' '}
        {s.roots.failed.toLocaleString()} failed · {s.roots.unfinished.toLocaleString()} unfinished
        {fails.length > 0 && (
          <>
            {' '}
            · failures:{' '}
            {fails.map(([k, n]) => `${k.toLowerCase()} ${n.toLocaleString()}`).join(', ')}
          </>
        )}
        {' · '}late responses {s.lateResponses.toLocaleString()} ·{' '}
        {(s.eventsProcessed / 1e6).toFixed(1)}M events
      </p>
      <table className="w-full text-left text-xs">
        <thead className="text-zinc-500">
          <tr>
            <th className="py-1 font-medium">Node</th>
            <th className="font-medium">Avg util</th>
            <th className="font-medium">Max util</th>
            <th className="font-medium">Mean latency</th>
            <th className="font-medium">Rejected</th>
            <th className="font-medium">Peak queue</th>
          </tr>
        </thead>
        <tbody className="font-mono text-zinc-300">
          {s.nodes
            .filter((n) => n.type !== 'client')
            .map((n) => (
              <tr key={n.id} className="border-t border-zinc-800">
                <td className="py-1 font-sans">{n.name}</td>
                <td>{(n.avgUtilization * 100).toFixed(0)}%</td>
                <td>{(n.maxUtilization * 100).toFixed(0)}%</td>
                <td>{fmtMs(n.meanLatencyMs)}</td>
                <td>{n.rejected.toLocaleString()}</td>
                <td>{n.peakQueue.toLocaleString()}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}
