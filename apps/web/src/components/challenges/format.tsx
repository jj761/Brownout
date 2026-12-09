// Shared bits of the challenge pages: difficulty, check rows and status labels.
import type {
  ChallengeCheck,
  ChallengeSummaryDto,
  Scenario,
  SubmissionStatus,
} from '@brownout/shared';
import { Loader2 } from 'lucide-react';
import { StatusIcon, STATUS_BORDER, STATUS_TEXT, type Status } from '../ui/status';
import { cx, fmtMs } from '../ui/ui';

const DIFFICULTY = ['', 'Easy', 'Medium', 'Hard', 'Expert'] as const;

export function Difficulty({ level }: { level: ChallengeSummaryDto['difficulty'] }) {
  return (
    <span className="inline-flex items-center gap-2 text-[13px] text-muted">
      <span aria-hidden className="flex gap-[3px]">
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={cx(
              'size-2.5 border-[1.5px]',
              i <= level ? 'border-ink bg-ink' : 'border-line-strong',
            )}
          />
        ))}
      </span>
      {DIFFICULTY[level]}
    </span>
  );
}

const CHECK_NAMES: Record<ChallengeCheck['name'], string> = {
  p50Ms: 'p50 latency',
  p99Ms: 'p99 latency',
  maxErrorRate: 'Error rate',
  minSuccessRatio: 'Success ratio',
  budgetPerHour: 'Cost',
  queuesDrained: 'Messages left in queues',
};

const RELATION: Record<ChallengeCheck['name'], string> = {
  p50Ms: '<',
  p99Ms: '<',
  maxErrorRate: '<',
  minSuccessRatio: '≥',
  budgetPerHour: '≤',
  queuesDrained: '=',
};

export function checkValue(name: ChallengeCheck['name'], v: number | null): string {
  if (v === null) return '–';
  if (name === 'p50Ms' || name === 'p99Ms') return fmtMs(v);
  if (name === 'budgetPerHour') return `$${v.toFixed(2)}/h`;
  if (name === 'queuesDrained') return v.toLocaleString();
  return `${(v * 100).toFixed(2)}%`;
}

export const checkLabel = (name: ChallengeCheck['name']) => CHECK_NAMES[name];
export const checkTarget = (c: Pick<ChallengeCheck, 'name' | 'target'>) =>
  `${RELATION[c.name]} ${checkValue(c.name, c.target)}`;

export function CheckRow({ check }: { check: ChallengeCheck }) {
  return (
    <li className="flex items-center gap-2 text-[13px]">
      <StatusIcon status={check.pass ? 'ok' : 'fail'} label={check.pass ? 'met' : 'missed'} />
      <span className="text-ink">{checkLabel(check.name)}</span>
      <span
        className={cx(
          'ml-auto font-medium tabular-nums',
          check.pass ? 'text-ink' : 'text-fail-ink',
        )}
      >
        {checkValue(check.name, check.actual)}
      </span>
      <span className="w-20 text-right text-muted tabular-nums">{checkTarget(check)}</span>
    </li>
  );
}

export type Goal = Pick<ChallengeCheck, 'name' | 'target'>;

/** The goals a challenge sets, as target-only checks. */
export function goals(scenario: Scenario, drain: boolean): Goal[] {
  const out: Goal[] = [];
  const slos = scenario.slos ?? {};
  for (const name of ['p50Ms', 'p99Ms', 'maxErrorRate', 'minSuccessRatio'] as const) {
    const target = slos[name];
    if (target !== undefined) out.push({ name, target });
  }
  if (scenario.budgetPerHour !== undefined) {
    out.push({ name: 'budgetPerHour', target: scenario.budgetPerHour });
  }
  if (drain) out.push({ name: 'queuesDrained', target: 0 });
  return out;
}

const STATUS: Record<SubmissionStatus, { label: string; status: Status }> = {
  queued: { label: 'Queued', status: 'neutral' },
  running: { label: 'Running', status: 'neutral' },
  passed: { label: 'Passed', status: 'ok' },
  failed: { label: 'Failed', status: 'fail' },
  error: { label: 'Error', status: 'warn' },
};

export function StatusPill({ status }: { status: SubmissionStatus }) {
  const s = STATUS[status];
  const busy = status === 'queued' || status === 'running';
  return (
    <span
      data-testid="submission-status"
      className={cx(
        'inline-flex h-7 items-center gap-1.5 rounded-sm border bg-raised px-2 text-[13px] font-medium',
        STATUS_BORDER[s.status],
        STATUS_TEXT[s.status],
      )}
    >
      {busy ? (
        <Loader2 className="size-3.5 animate-spin" aria-hidden />
      ) : (
        <StatusIcon status={s.status} className="size-3.5" />
      )}
      {s.label}
    </span>
  );
}

export const money = (v: number) => `$${v.toFixed(3)}/h`;
