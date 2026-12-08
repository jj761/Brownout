import type { ReactNode } from 'react';

/** A centred page-level message: loading, not found, log in first. */
export function Message({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mx-auto mt-24 max-w-md space-y-3 text-center">
      <h1 className="text-lg font-semibold">{title}</h1>
      {children && <div className="text-sm text-zinc-400">{children}</div>}
    </div>
  );
}
