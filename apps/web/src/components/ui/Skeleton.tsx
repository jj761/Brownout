// Loading placeholders shaped like the content they stand in for, so pages don't jump when
// the data arrives. Each page-level skeleton announces "Loading" to screen readers once.
import { cx } from './ui';

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx('animate-pulse rounded-md bg-zinc-800/70', className)} />;
}

function Status({ label }: { label: string }) {
  return (
    <p role="status" className="sr-only">
      {label}
    </p>
  );
}

/** A page with a heading and a list of rows or cards. */
export function PageSkeleton({
  label = 'Loading…',
  rows = 4,
  cards = false,
  width = 'max-w-3xl',
}: {
  label?: string;
  rows?: number;
  cards?: boolean;
  width?: string;
}) {
  return (
    <div className={cx('mx-auto px-6 py-8', width)}>
      <Status label={label} />
      <Skeleton className="h-6 w-48" />
      <Skeleton className="mt-3 h-4 w-full max-w-xl" />
      <div className={cx('mt-6', cards ? 'grid gap-4 sm:grid-cols-2' : 'space-y-2')}>
        {Array.from({ length: rows }, (_, i) => (
          <Skeleton key={i} className={cards ? 'h-24 rounded-xl' : 'h-12 rounded-lg'} />
        ))}
      </div>
    </div>
  );
}

/** The editor layout: top bar, palette, canvas and inspector. */
export function EditorSkeleton({ label = 'Loading the editor…' }: { label?: string }) {
  return (
    <div className="flex h-full flex-col">
      <Status label={label} />
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-zinc-800 px-3">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="ml-auto h-7 w-64" />
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="hidden w-64 shrink-0 space-y-2 border-r border-zinc-800 p-3 lg:block">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
        <div className="flex-1 p-6">
          <Skeleton className="h-full rounded-xl opacity-40" />
        </div>
        <div className="hidden w-80 shrink-0 space-y-3 border-l border-zinc-800 p-3 lg:block">
          <Skeleton className="h-5 w-32" />
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-8" />
          ))}
        </div>
      </div>
    </div>
  );
}
