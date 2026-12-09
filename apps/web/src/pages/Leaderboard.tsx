// /challenges/:slug/leaderboard: each player's cheapest passing design, cheapest first.
import { ArrowLeft } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { isApiError } from '../api/client';
import { useLeaderboard, useMe } from '../api/hooks';
import { money } from '../components/challenges/format';
import { Message } from '../components/ui/Message';
import { Empty, Page } from '../components/ui/page';
import { PageSkeleton } from '../components/ui/Skeleton';
import { Button, cx } from '../components/ui/ui';

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function Leaderboard() {
  const { slug = '' } = useParams();
  const board = useLeaderboard(slug);
  const me = useMe();

  if (board.isError) {
    return isApiError(board.error) && board.error.status === 404 ? (
      <Message title="Challenge not found">
        <p>There is no challenge at this address, so it has no leaderboard.</p>
        <Link to="/challenges" className="text-link">
          See all challenges
        </Link>
      </Message>
    ) : (
      <Message title="Could not load the leaderboard">
        <p>The server did not answer. Check your connection, then try again.</p>
        <Button onClick={() => void board.refetch()}>Try again</Button>
      </Message>
    );
  }
  if (board.isPending) return <PageSkeleton label="Loading the leaderboard" rows={5} />;
  const { challenge, entries } = board.data;

  return (
    <Page
      back={
        <Link
          to={`/challenges/${slug}`}
          className="inline-flex items-center gap-1 text-muted hover:text-ink"
        >
          <ArrowLeft className="size-4" aria-hidden /> {challenge.title}
        </Link>
      }
      title="Leaderboard"
      lead="The cheapest passing design per player. Equal costs share a rank; the earlier one is listed first."
    >
      {entries.length === 0 ? (
        <Empty>
          Nobody has solved this challenge yet.{' '}
          <Link to={`/challenges/${slug}`} className="text-link">
            Be the first
          </Link>
        </Empty>
      ) : (
        <table className="data-table" aria-label="Leaderboard">
          <thead>
            <tr>
              <th scope="col" className="w-16 num">
                Rank
              </th>
              <th scope="col">Player</th>
              <th scope="col" className="num">
                Cost
              </th>
              <th scope="col" className="num">
                Verified
              </th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr
                key={e.submissionId}
                className={cx(e.username === me.data?.username && 'is-mine')}
              >
                <td className="num font-medium">{e.rank}</td>
                <td>
                  <Link
                    to={`/submissions/${e.submissionId}`}
                    className="row-link inline-flex items-center gap-2"
                  >
                    {e.avatarUrl && (
                      <img src={e.avatarUrl} alt="" className="size-5 rounded-full" />
                    )}
                    {e.username}
                    {e.username === me.data?.username && (
                      <span className="text-xs font-normal text-muted">(you)</span>
                    )}
                  </Link>
                </td>
                <td className="num font-medium">{money(e.costPerHour)}</td>
                <td className="num text-muted">{when.format(new Date(e.finishedAt))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Page>
  );
}
