export function Placeholder({ title, milestone }: { title: string; milestone: string }) {
  return (
    <section className="mx-auto max-w-3xl px-6 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 text-zinc-400">Coming in {milestone}.</p>
    </section>
  );
}
