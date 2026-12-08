// /submissions/:id: a submission's verdict, live while it is verified (server-sent events).
import type { SubmissionDto } from '@brownout/shared';
import { ArrowLeft, ExternalLink, Trophy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { isApiError } from '../api/client';
import { getSubmission } from '../api/hooks';
import { CheckRow, money, StatusPill } from '../components/challenges/format';
import { Message } from '../components/ui/Message';
import { PageSkeleton } from '../components/ui/Skeleton';
import { Button, cx, fmtMs } from '../components/ui/ui';

const TERMINAL = new Set(['passed', 'failed', 'error']);
const pct = (v: number | null) => (v === null ? '–' : `${(v * 100).toFixed(2)}%`);

type Load = { kind: 'loading' } | { kind: 'missing' } | { kind: 'failed' } | { kind: 'ready' };

export default function SubmissionPage() {
  const { id = '' } = useParams();
  return <Submission key={id} id={id} />;
}

function Submission({ id }: { id: string }) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [sub, setSub] = useState<SubmissionDto | null>(null);

  useEffect(() => {
    let live = true;
    let source: EventSource | null = null;
    getSubmission(id).then(
      (s) => {
        if (!live) return;
        setSub(s);
        setLoad({ kind: 'ready' });
        if (TERMINAL.has(s.status)) return;
        source = new EventSource(`/api/submissions/${id}/events`);
        source.addEventListener('submission', (e) => {
          const next = JSON.parse((e as MessageEvent<string>).data) as SubmissionDto;
          setSub(next);
          if (TERMINAL.has(next.status)) source?.close();
        });
      },
      (e: unknown) => {
        if (live)
          setLoad(isApiError(e) && e.status === 404 ? { kind: 'missing' } : { kind: 'failed' });
      },
    );
    return () => {
      live = false;
      source?.close();
    };
  }, [id]);

  if (load.kind === 'missing') return <Message title="Submission not found" />;
  if (load.kind === 'failed') {
    return (
      <Message title="Could not load the submission">
        <Button onClick={() => window.location.reload()}>Try again</Button>
      </Message>
    );
  }
  if (sub === null) return <PageSkeleton width="max-w-4xl" rows={3} />;

  const slug = sub.challenge.slug;
  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <Link
        to={`/challenges/${slug}`}
        className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-amber-300"
      >
        <ArrowLeft className="size-3.5" aria-hidden /> {sub.challenge.title}
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Submission by {sub.username}</h1>
        <StatusPill status={sub.status} />
        <div className="ml-auto flex items-center gap-4 text-xs">
          {sub.snapshotSlug && (
            <Link
              to={`/s/${sub.snapshotSlug}`}
              className="inline-flex items-center gap-1 text-zinc-400 hover:text-amber-300"
            >
              <ExternalLink className="size-3.5" aria-hidden /> Open submitted design
            </Link>
          )}
          <Link
            to={`/challenges/${slug}/leaderboard`}
            className="inline-flex items-center gap-1 text-zinc-400 hover:text-amber-300"
          >
            <Trophy className="size-3.5" aria-hidden /> Leaderboard
          </Link>
        </div>
      </div>

      <Verdict sub={sub} />

      {sub.results && (
        <div className="mt-6 grid gap-3 md:grid-cols-2" aria-label="Results per hidden seed">
          {sub.results.map((r) => (
            <section
              key={r.seed}
              className={cx(
                'rounded-xl border p-3',
                r.pass ? 'border-zinc-800' : 'border-red-900/70 bg-red-950/10',
              )}
            >
              <div className="mb-2 flex items-center gap-2">
                <h2 className="font-mono text-xs text-zinc-300">{r.seed}</h2>
                <span className={cx('text-xs', r.pass ? 'text-emerald-400' : 'text-red-400')}>
                  {r.pass ? 'passed' : 'failed'}
                </span>
                <span className="ml-auto font-mono text-[11px] text-zinc-500 tabular-nums">
                  p50 {fmtMs(r.p50Ms)} · p99 {fmtMs(r.p99Ms)} · ok {pct(r.successRatio)}
                </span>
              </div>
              <ul className="space-y-1">
                {r.checks.map((c) => (
                  <CheckRow key={c.name} check={c} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function Verdict({ sub }: { sub: SubmissionDto }) {
  const box = 'mt-4 rounded-xl border px-4 py-3 text-sm';
  switch (sub.status) {
    case 'queued':
      return (
        <p className={cx(box, 'border-zinc-800 text-zinc-400')}>Waiting for a verification slot…</p>
      );
    case 'running':
      return (
        <p className={cx(box, 'border-sky-900 text-sky-200')}>
          Running your design on five hidden seeds. This usually takes under a minute.
        </p>
      );
    case 'passed':
      return (
        <p className={cx(box, 'border-emerald-900 bg-emerald-950/20 text-emerald-200')}>
          Passed on every hidden seed at{' '}
          <span className="font-mono">{money(sub.costPerHour ?? 0)}</span> (the most expensive seed
          counts).
        </p>
      );
    case 'failed':
      return (
        <p className={cx(box, 'border-red-900 bg-red-950/20 text-red-200')}>
          Missed a goal on {sub.results?.filter((r) => !r.pass).length ?? 0} of{' '}
          {sub.results?.length ?? 0} hidden seeds. The failing checks are marked below.
        </p>
      );
    case 'error':
      return (
        <p className={cx(box, 'border-amber-900 bg-amber-950/20 text-amber-200')}>
          {sub.error ?? 'Verification failed.'}
        </p>
      );
  }
}
