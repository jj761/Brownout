import { Link } from 'react-router';

export default function Landing() {
  return (
    <section className="mx-auto max-w-4xl px-6 py-24">
      <h1 className="text-5xl font-semibold tracking-tight text-balance">
        Watch your architecture fail before production does.
      </h1>
      <p className="mt-6 max-w-2xl text-lg text-zinc-400">
        Brownout is a system design simulator. Drag in load balancers, services, caches and
        databases, send real traffic, and watch queues fill, latency spike and failures cascade.
      </p>
      <div className="mt-10 flex gap-3">
        <Link
          to="/play"
          className="rounded-xl bg-amber-500 px-5 py-2.5 font-medium text-zinc-950 hover:bg-amber-400"
        >
          Open the sandbox
        </Link>
        <Link
          to="/challenges"
          className="rounded-xl border border-zinc-700 px-5 py-2.5 font-medium hover:bg-zinc-800"
        >
          Try a challenge
        </Link>
      </div>
    </section>
  );
}
