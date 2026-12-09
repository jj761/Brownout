// Results card: the run summary with SLO badges and cost.
import type { RunSummary, SloResult } from '@brownout/shared';
import { useRunStore } from '../../stores/runStore';
import { StatusIcon } from '../ui/status';
import { compact, cx, fmtMs } from '../ui/ui';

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
    <div className="border-l border-line pl-3">
      <div className="text-xs text-muted">{label}</div>
      <div className={cx('text-xl font-medium tabular-nums', tone ?? 'text-ink')}>{value}</div>
    </div>
  );
}

const pct = (v: number | null) => (v === null ? '–' : `${(v * 100).toFixed(2)}%`);

export function Results() {
  const summary = useRunStore((s) => s.summary);
  const status = useRunStore((s) => s.status);
  if (summary === null) {
    return (
      <p className="px-4 py-3 text-sm text-muted">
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
    <div className="h-full space-y-4 overflow-y-auto px-4 py-3" data-testid="results">
      {s.slo && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <span
            className={cx(
              'flex items-center gap-2 text-sm font-medium',
              s.slo.pass ? 'text-ok-ink' : 'text-fail-ink',
            )}
          >
            <StatusIcon status={s.slo.pass ? 'ok' : 'fail'} />
            {s.slo.pass ? 'All objectives met' : 'Objectives missed'}
          </span>
          {s.slo.results.map((r) => (
            <span key={r.name} className="flex items-center gap-1.5 text-xs">
              <StatusIcon
                status={r.pass ? 'ok' : 'fail'}
                label={r.pass ? 'pass' : 'fail'}
                className="size-3.5"
              />
              {SLO_NAMES[r.name]}{' '}
              <span className={cx('font-medium', r.pass ? 'text-ink' : 'text-fail-ink')}>
                {sloValue(r, r.actual)}
              </span>
              <span className="text-muted">target {sloValue(r, r.target)}</span>
            </span>
          ))}
        </div>
      )}
      <div className="grid grid-cols-4 gap-y-3 xl:grid-cols-8">
        <Stat
          label="Success ratio"
          value={pct(s.successRatio)}
          tone={s.successRatio !== null && s.successRatio < 0.99 ? 'text-fail-ink' : 'text-ok-ink'}
        />
        <Stat label="Error rate" value={pct(s.errorRate)} />
        <Stat label="p50" value={fmtMs(s.latency.p50)} />
        <Stat label="p99" value={fmtMs(s.latency.p99)} />
        <Stat label="p99.9" value={fmtMs(s.latency.p999)} />
        <Stat label="Goodput" value={`${compact(s.goodputRps)}/s`} />
        <Stat label="Cost" value={`$${s.costPerHour.toFixed(2)}/h`} />
        <Stat label="Retries" value={compact(s.retriesTotal)} />
      </div>
      <p className="text-xs text-muted">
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
      <table className="w-full text-left text-xs tabular-nums">
        <thead className="text-muted [&_th]:h-8 [&_th]:font-medium [&_th:not(:first-child)]:text-right">
          <tr className="border-b border-line">
            <th>Node</th>
            <th>Avg util</th>
            <th>Max util</th>
            <th>Mean latency</th>
            <th>Rejected</th>
            <th>Peak queue</th>
          </tr>
        </thead>
        <tbody className="[&_td:not(:first-child)]:text-right">
          {s.nodes
            .filter((n) => n.type !== 'client')
            .map((n) => (
              <tr key={n.id} className="h-8 border-b border-line">
                <td className="font-medium">{n.name}</td>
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
