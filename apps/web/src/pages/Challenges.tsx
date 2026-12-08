// /challenges: the catalog. Each card opens the challenge; solved ones are marked.
import { CheckCircle2, Trophy } from 'lucide-react';
import { Link } from 'react-router';
import { useChallenges } from '../api/hooks';
import { Difficulty } from '../components/challenges/format';
import { Skeleton } from '../components/ui/Skeleton';

export default function Challenges() {
  const list = useChallenges();
  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <h1 className="text-xl font-semibold">Challenges</h1>
      <p className="mt-1 max-w-2xl text-sm text-zinc-400">
        Each challenge fixes the traffic, the failures and the hardware. Build a design that meets
        every goal on five hidden seeds, as cheaply as you can. The cheapest passing designs top the
        leaderboard.
      </p>
      {list.isPending && (
        <div className="mt-6 grid gap-4 sm:grid-cols-2" role="status" aria-label="Loading">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      )}
      {list.isError && (
        <p className="mt-6 text-sm text-red-400">
          Could not load the challenges.{' '}
          <button type="button" className="underline" onClick={() => void list.refetch()}>
            Retry
          </button>
        </p>
      )}
      {list.data && (
        <ul className="mt-6 grid gap-4 sm:grid-cols-2" aria-label="Challenges">
          {list.data.map((c, i) => (
            <li
              key={c.slug}
              className="flex flex-col rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 hover:border-zinc-700"
            >
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-zinc-500">{i + 1}</span>
                <Link
                  to={`/challenges/${c.slug}`}
                  className="font-medium text-zinc-100 hover:text-amber-300"
                >
                  {c.title}
                </Link>
                {c.solved && (
                  <span className="ml-auto inline-flex items-center gap-1 text-xs text-emerald-400">
                    <CheckCircle2 className="size-3.5" aria-hidden /> Solved
                  </span>
                )}
              </div>
              <div className="mt-3 flex items-center justify-between">
                <Difficulty level={c.difficulty} />
                <Link
                  to={`/challenges/${c.slug}/leaderboard`}
                  className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-amber-300"
                >
                  <Trophy className="size-3.5" aria-hidden /> Leaderboard
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
