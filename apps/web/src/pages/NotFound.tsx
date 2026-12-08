import { Link } from 'react-router';

export function NotFound() {
  return (
    <section className="mx-auto max-w-3xl px-6 py-16">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <Link to="/" className="mt-4 inline-block text-amber-400 hover:underline">
        Back to home
      </Link>
    </section>
  );
}
