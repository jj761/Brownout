// The frame of a list or result page (DESIGN.md, Tool surface): the 1280px wrap, a 28px title
// with one line under it, actions on the right, then the content. It scrolls inside the main
// area so the global bar stays put.
import type { ReactNode } from 'react';
import { StatusIcon } from './status';
import { Button } from './ui';

export function Page({
  title,
  lead,
  back,
  actions,
  children,
}: {
  title: ReactNode;
  lead?: ReactNode;
  back?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-[1280px] px-6 py-10 lg:px-10">
        {back && <div className="mb-3 text-sm">{back}</div>}
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <h1 className="text-[28px] leading-[34px] font-medium tracking-[-0.02em]">{title}</h1>
            {lead && <p className="mt-2 max-w-3xl text-sm text-muted">{lead}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
        <div className="mt-8">{children}</div>
      </div>
    </div>
  );
}

/** A load that failed inside a page: what went wrong, and the way to try again. */
export function LoadError({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-raised px-4 py-3 text-sm"
    >
      <StatusIcon status="fail" />
      <span className="min-w-0 flex-1">
        {what} The server did not answer; check your connection, then try again.
      </span>
      <Button onClick={onRetry}>Try again</Button>
    </div>
  );
}

/** Nothing to list yet: one line saying why, and the way to start. */
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-md border border-dashed border-line-strong px-6 py-10 text-center text-sm text-muted">
      {children}
    </div>
  );
}
