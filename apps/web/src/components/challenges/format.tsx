// Shared bits of the challenge pages: difficulty, check rows and status labels.
import type {
  ChallengeCheck,
  ChallengeSummaryDto,
  Scenario,
  SubmissionStatus,
} from '@brownout/shared';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { cx, fmtMs } from '../ui/ui';

const DIFFICULTY = ['', 'Easy', 'Medium', 'Hard', 'Expert'] as const;

export function Difficulty({ level }: { level: ChallengeSummaryDto['difficulty'] }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
      <span aria-hidden className="flex gap-0.5">
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={cx('size-1.5 rounded-full', i <= level ? 'bg-amber-400' : 'bg-zinc-700')}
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
  const Icon = check.pass ? CheckCircle2 : XCircle;
  return (
    <li className="flex items-center gap-2 text-xs">
      <Icon
        className={cx('size-3.5 shrink-0', check.pass ? 'text-emerald-400' : 'text-red-400')}
        aria-label={check.pass ? 'met' : 'missed'}
      />
      <span className="text-zinc-300">{checkLabel(check.name)}</span>
      <span className="ml-auto font-mono text-zinc-200 tabular-nums">
        {checkValue(check.name, check.actual)}
      </span>
      <span className="w-20 text-right font-mono text-zinc-500 tabular-nums">
        {checkTarget(check)}
      </span>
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

const STATUS: Record<SubmissionStatus, { label: string; tone: string }> = {
  queued: { label: 'Queued', tone: 'border-zinc-700 text-zinc-300' },
  running: { label: 'Running', tone: 'border-sky-700 text-sky-300' },
  passed: { label: 'Passed', tone: 'border-emerald-700 text-emerald-300' },
  failed: { label: 'Failed', tone: 'border-red-800 text-red-300' },
  error: { label: 'Error', tone: 'border-amber-700 text-amber-300' },
};

export function StatusPill({ status }: { status: SubmissionStatus }) {
  const s = STATUS[status];
  const busy = status === 'queued' || status === 'running';
  return (
    <span
      data-testid="submission-status"
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium',
        s.tone,
      )}
    >
      {busy && <Loader2 className="size-3 animate-spin" aria-hidden />}
      {s.label}
    </span>
  );
}

export const money = (v: number) => `$${v.toFixed(3)}/h`;
