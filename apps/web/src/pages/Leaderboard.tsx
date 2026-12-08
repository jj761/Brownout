// /challenges/:slug/leaderboard: each player's cheapest passing design, cheapest first.
import { ArrowLeft } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { isApiError } from '../api/client';
import { useLeaderboard, useMe } from '../api/hooks';
import { money } from '../components/challenges/format';
import { Message } from '../components/ui/Message';
import { PageSkeleton } from '../components/ui/Skeleton';
import { Button, cx } from '../components/ui/ui';

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function Leaderboard() {
  const { slug = '' } = useParams();
  const board = useLeaderboard(slug);
  const me = useMe();

  if (board.isError) {
    return isApiError(board.error) && board.error.status === 404 ? (
      <Message title="Challenge not found" />
    ) : (
      <Message title="Could not load the leaderboard">
        <Button onClick={() => void board.refetch()}>Try again</Button>
      </Message>
    );
  }
  if (board.isPending) return <PageSkeleton rows={5} />;
  const { challenge, entries } = board.data;

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <Link
        to={`/challenges/${slug}`}
        className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-amber-300"
      >
        <ArrowLeft className="size-3.5" aria-hidden /> {challenge.title}
      </Link>
      <h1 className="mt-2 text-xl font-semibold">Leaderboard</h1>
      <p className="mt-1 text-sm text-zinc-400">
        Cheapest passing design per player. Equal costs share a rank; the earlier one is listed
        first.
      </p>
      {entries.length === 0 ? (
        <p className="mt-6 rounded-xl border border-dashed border-zinc-800 p-8 text-center text-sm text-zinc-400">
          Nobody has solved this challenge yet.{' '}
          <Link to={`/challenges/${slug}`} className="text-amber-400 hover:underline">
            Be the first.
          </Link>
        </p>
      ) : (
        <table className="mt-6 w-full text-sm" aria-label="Leaderboard">
          <thead>
            <tr className="border-b border-zinc-800 text-left text-xs text-zinc-500">
              <th className="w-14 py-2 font-medium">Rank</th>
              <th className="py-2 font-medium">Player</th>
              <th className="py-2 text-right font-medium">Cost</th>
              <th className="py-2 text-right font-medium">Verified</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr
                key={e.submissionId}
                className={cx(
                  'border-b border-zinc-900',
                  e.username === me.data?.username && 'bg-amber-500/5',
                )}
              >
                <td className="py-2 font-mono text-zinc-400 tabular-nums">{e.rank}</td>
                <td className="py-2">
                  <Link
                    to={`/submissions/${e.submissionId}`}
                    className="inline-flex items-center gap-2 hover:text-amber-300"
                  >
                    {e.avatarUrl && (
                      <img src={e.avatarUrl} alt="" className="size-5 rounded-full" />
                    )}
                    {e.username}
                  </Link>
                </td>
                <td className="py-2 text-right font-mono tabular-nums">{money(e.costPerHour)}</td>
                <td className="py-2 text-right text-xs text-zinc-500">
                  {when.format(new Date(e.finishedAt))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
