import type { ReactNode } from 'react';

/** A page-level message: not found, log in first, an error with its way out. */
export function Message({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mx-auto mt-24 max-w-md space-y-3 px-6">
      <h1 className="text-[28px] leading-[34px] font-medium tracking-[-0.02em]">{title}</h1>
      {children && <div className="space-y-3 text-sm text-muted">{children}</div>}
    </div>
  );
}
