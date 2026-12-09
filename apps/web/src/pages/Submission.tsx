// /submissions/:id: a submission's verdict, live while it is verified (server-sent events).
import type { SubmissionDto } from '@brownout/shared';
import { ArrowLeft, ExternalLink, Loader2, Trophy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { isApiError } from '../api/client';
import { getSubmission } from '../api/hooks';
import { CheckRow, money, StatusPill } from '../components/challenges/format';
import { Message } from '../components/ui/Message';
import { Page } from '../components/ui/page';
import { PageSkeleton } from '../components/ui/Skeleton';
import { STATUS_BORDER, StatusIcon, type Status } from '../components/ui/status';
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

  if (load.kind === 'missing') {
    return (
      <Message title="Submission not found">
        <p>There is no submission at this address. Check the link you followed.</p>
        <Link to="/challenges" className="text-link">
          See all challenges
        </Link>
      </Message>
    );
  }
  if (load.kind === 'failed') {
    return (
      <Message title="Could not load the submission">
        <p>The server did not answer. Check your connection, then try again.</p>
        <Button onClick={() => window.location.reload()}>Try again</Button>
      </Message>
    );
  }
  if (sub === null) return <PageSkeleton label="Loading the submission" rows={3} />;

  const slug = sub.challenge.slug;
  return (
    <Page
      back={
        <Link
          to={`/challenges/${slug}`}
          className="inline-flex items-center gap-1 text-muted hover:text-ink"
        >
          <ArrowLeft className="size-4" aria-hidden /> {sub.challenge.title}
        </Link>
      }
      title={
        <span className="flex flex-wrap items-center gap-3">
          Submission by {sub.username}
          <StatusPill status={sub.status} />
        </span>
      }
      actions={
        <>
          {sub.snapshotSlug && (
            <Link to={`/s/${sub.snapshotSlug}`} className="tool-btn">
              <ExternalLink className="size-4" aria-hidden /> Open the submitted design
            </Link>
          )}
          <Link to={`/challenges/${slug}/leaderboard`} className="tool-btn">
            <Trophy className="size-4" aria-hidden /> Leaderboard
          </Link>
        </>
      }
    >
      <Verdict sub={sub} />

      {sub.results && (
        <div className="mt-6 grid gap-4 md:grid-cols-2" aria-label="Results per hidden seed">
          {sub.results.map((r) => (
            <section
              key={r.seed}
              className={cx(
                'rounded-md border bg-raised p-4',
                r.pass ? 'border-line' : STATUS_BORDER.fail,
              )}
            >
              <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-line pb-2">
                <StatusIcon status={r.pass ? 'ok' : 'fail'} label={r.pass ? 'passed' : 'failed'} />
                <h2 className="text-sm font-medium">
                  Seed <span className="font-mono text-[13px]">{r.seed}</span>
                </h2>
                <span className="ml-auto text-xs text-muted tabular-nums">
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
    </Page>
  );
}

function Verdict({ sub }: { sub: SubmissionDto }) {
  const line = (status: Status, body: React.ReactNode, busy = false) => (
    <p
      className={cx(
        'flex items-start gap-2.5 rounded-md border bg-raised px-4 py-3 text-sm',
        STATUS_BORDER[status],
      )}
    >
      {busy ? (
        <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-muted" aria-hidden />
      ) : (
        <StatusIcon status={status} className="mt-0.5" />
      )}
      <span>{body}</span>
    </p>
  );
  switch (sub.status) {
    case 'queued':
      return line(
        'neutral',
        'Waiting for a verification slot. This page updates on its own.',
        true,
      );
    case 'running':
      return line(
        'neutral',
        'Running your design on five hidden seeds. This usually takes under a minute.',
        true,
      );
    case 'passed':
      return line(
        'ok',
        <>
          Passed on every hidden seed at{' '}
          <span className="font-medium tabular-nums">{money(sub.costPerHour ?? 0)}</span> (the most
          expensive seed counts).
        </>,
      );
    case 'failed':
      return line(
        'fail',
        <>
          Missed a goal on {sub.results?.filter((r) => !r.pass).length ?? 0} of{' '}
          {sub.results?.length ?? 0} hidden seeds. The failing checks are marked below; adjust the
          design and submit again.
        </>,
      );
    case 'error':
      return line(
        'warn',
        <>
          {sub.error ?? 'Verification failed.'} Nothing was ranked; submit the design again from the
          challenge page.
        </>,
      );
  }
}
