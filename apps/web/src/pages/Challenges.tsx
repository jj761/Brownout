// /challenges: the catalog as a table. Each title opens the challenge; solved ones are marked.
import { Link } from 'react-router';
import { useChallenges } from '../api/hooks';
import { Difficulty } from '../components/challenges/format';
import { LoadError, Page } from '../components/ui/page';
import { Skeleton } from '../components/ui/Skeleton';
import { StatusIcon } from '../components/ui/status';

export default function Challenges() {
  const list = useChallenges();
  return (
    <Page
      title="Challenges"
      lead="Each challenge sets the traffic, the faults and the hardware prices. Meet every goal on five hidden seeds, as cheaply as you can: the cheapest passing designs top the leaderboard."
    >
      {list.isPending && (
        <div role="status" aria-label="Loading the challenges" className="border-t border-line">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="flex h-10 items-center gap-6 border-b border-line px-3">
              <Skeleton className="h-3.5 w-40" />
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="ml-auto h-3.5 w-20" />
            </div>
          ))}
        </div>
      )}
      {list.isError && (
        <LoadError what="Could not load the challenges." onRetry={() => void list.refetch()} />
      )}
      {list.data && (
        <table className="data-table" aria-label="Challenges">
          <thead>
            <tr>
              <th scope="col" className="w-12 num">
                #
              </th>
              <th scope="col">Challenge</th>
              <th scope="col">Level</th>
              <th scope="col">Status</th>
              <th scope="col" className="num">
                Ranking
              </th>
            </tr>
          </thead>
          <tbody>
            {list.data.map((c, i) => (
              <tr key={c.slug}>
                <td className="num text-muted">{i + 1}</td>
                <td>
                  <Link to={`/challenges/${c.slug}`} className="row-link">
                    {c.title}
                  </Link>
                </td>
                <td>
                  <Difficulty level={c.difficulty} />
                </td>
                <td>
                  {c.solved ? (
                    <span className="inline-flex items-center gap-1.5 text-ok-ink">
                      <StatusIcon status="ok" className="size-3.5" /> Solved
                    </span>
                  ) : (
                    <span className="text-muted">Not solved yet</span>
                  )}
                </td>
                <td className="num">
                  <Link to={`/challenges/${c.slug}/leaderboard`} className="text-link">
                    Leaderboard
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Page>
  );
}
