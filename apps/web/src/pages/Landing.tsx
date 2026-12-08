// /: the hero, a live Retry Storm demo, what Brownout offers, and where to start.
import { Activity, FlaskConical, Sigma, Trophy, Zap } from 'lucide-react';
import { lazy, Suspense, type ReactNode } from 'react';
import { Link } from 'react-router';

// The demo pulls in the editor canvas and the simulation worker: load it after the hero.
const LiveDemo = lazy(() => import('../components/landing/LiveDemo'));

const FEATURES: { icon: typeof Sigma; title: string; body: ReactNode }[] = [
  {
    icon: Sigma,
    title: 'Real queueing math',
    body: (
      <>
        A deterministic discrete-event engine checked against queueing theory: M/M/1, M/M/c,
        M/M/1/K, M/D/1 and Little&apos;s Law. Same design, same seed, same run, every time.
      </>
    ),
  },
  {
    icon: Zap,
    title: 'Chaos on demand',
    body: (
      <>
        Crash or hang replicas, slow a database, partition a link or take a whole zone down while
        the run is going, then share the run as a link that replays it exactly.
      </>
    ),
  },
  {
    icon: Trophy,
    title: 'Challenges and a leaderboard',
    body: (
      <>
        Five problems with fixed traffic, failures and hardware. Meet every goal on hidden seeds as
        cheaply as you can; the server verifies your design and ranks it by cost.
      </>
    ),
  },
];

function DemoPlaceholder() {
  return (
    <div
      aria-hidden
      className="h-[22rem] animate-pulse rounded-2xl border border-zinc-800 bg-zinc-900/50 sm:h-[26rem] lg:h-[30rem]"
    />
  );
}

export default function Landing() {
  return (
    <div className="h-full overflow-y-auto">
      <section className="mx-auto max-w-6xl px-6 pt-16 pb-10 sm:pt-20">
        <p className="flex items-center gap-2 text-sm font-medium text-amber-400">
          <Activity className="size-4" aria-hidden /> System design simulator
        </p>
        <h1 className="mt-4 max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
          Watch your architecture fail before production does.
        </h1>
        <p className="mt-6 max-w-2xl text-lg text-zinc-400">
          Drag in load balancers, services, caches, queues and databases, send real traffic, and
          watch queues fill, latency spike and failures cascade. Then fix it and watch it hold.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            to="/play"
            className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 font-medium text-black hover:brightness-110"
          >
            <FlaskConical className="size-4" aria-hidden /> Open the sandbox
          </Link>
          <Link
            to="/challenges"
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 px-5 py-2.5 font-medium hover:bg-zinc-800"
          >
            <Trophy className="size-4" aria-hidden /> Try a challenge
          </Link>
        </div>
      </section>

      <section aria-label="Live demo" className="mx-auto max-w-6xl px-6">
        <Suspense fallback={<DemoPlaceholder />}>
          <LiveDemo />
        </Suspense>
        <p className="mt-3 text-sm text-zinc-400">
          A 10-second database slowdown at 20 s. Before the fix, immediate client retries triple the
          load and the system never recovers. Switch to <em>After the fix</em> to see backoff,
          deadline propagation and a circuit breaker bring it back.
        </p>
      </section>

      <section aria-labelledby="features" className="mx-auto max-w-6xl px-6 py-16">
        <h2 id="features" className="sr-only">
          Features
        </h2>
        <ul className="grid gap-6 md:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, body }) => (
            <li key={title} className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5">
              <Icon className="size-5 text-amber-400" aria-hidden />
              <h3 className="mt-3 font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-zinc-400">{body}</p>
            </li>
          ))}
        </ul>
        <div className="mt-12 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-zinc-800 pt-8 text-sm">
          <span className="text-zinc-300">Ready to break something?</span>
          <Link to="/play" className="font-medium text-amber-400 hover:underline">
            Open the sandbox
          </Link>
          <Link to="/challenges" className="font-medium text-amber-400 hover:underline">
            Browse the challenges
          </Link>
          <a
            href="https://github.com/jj761/Brownout"
            className="ml-auto text-zinc-400 hover:text-zinc-100"
          >
            Source on GitHub
          </a>
        </div>
      </section>
    </div>
  );
}
