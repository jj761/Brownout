import { Link } from 'react-router';

export function NotFound() {
  return (
    <section className="mx-auto max-w-[1280px] px-6 py-24 lg:px-10">
      <h1 className="text-[28px] leading-[34px] font-medium tracking-[-0.02em]">Page not found</h1>
      <p className="mt-2 text-sm text-muted">
        The address may be mistyped, or the page was moved. Start again from one of these.
      </p>
      <p className="mt-4 flex gap-6 text-sm">
        <Link to="/play" className="text-link">
          Open the sandbox
        </Link>
        <Link to="/challenges" className="text-link">
          See the challenges
        </Link>
      </p>
    </section>
  );
}
