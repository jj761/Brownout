// Loading placeholders shaped like the content they stand in for, so pages don't jump when
// the data arrives. Each page-level skeleton announces "Loading" to screen readers once.
import { cx } from './ui';

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx('skeleton', className)} />;
}

function Status({ label }: { label: string }) {
  return (
    <p role="status" className="sr-only">
      {label}
    </p>
  );
}

/** A list or result page: the title, its line, then table rows. */
export function PageSkeleton({ label = 'Loading…', rows = 4 }: { label?: string; rows?: number }) {
  return (
    <div className="mx-auto w-full max-w-[1280px] px-6 py-10 lg:px-10">
      <Status label={label} />
      <Skeleton className="h-8 w-56" />
      <Skeleton className="mt-3 h-4 w-full max-w-xl" />
      <div className="mt-8 border-t border-line">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex h-12 items-center gap-6 border-b border-line">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="ml-auto h-4 w-24" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** The editor layout: toolbar, palette, canvas, inspector and bottom panel. */
export function EditorSkeleton({ label = 'Loading the editor…' }: { label?: string }) {
  return (
    <div className="flex h-full flex-col">
      <Status label={label} />
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="ml-auto h-8 w-72" />
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="hidden w-58 shrink-0 space-y-4 border-r border-line p-4 lg:block">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3.5 w-44" />
            </div>
          ))}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex-1 bg-surface" />
          <div className="h-58 border-t border-line" />
        </div>
        <div className="hidden w-72 shrink-0 space-y-4 border-l border-line p-4 lg:block">
          <Skeleton className="h-5 w-32" />
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-8" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
