// Small shared UI primitives (buttons, labels).
import type { ButtonHTMLAttributes, ReactNode } from 'react';

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const VARIANTS: Record<Variant, string> = {
  primary: 'tool-btn--primary',
  secondary: '',
  ghost: 'tool-btn--quiet',
  danger: 'tool-btn--danger',
};

/** A tool button (DESIGN.md: 32px, a 1px line); `sm` is 28px for dense rows. */
export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' }) {
  return (
    <button
      type="button"
      className={cx('tool-btn', size === 'sm' && 'h-7 px-2', VARIANTS[variant], className)}
      {...props}
    />
  );
}

/** A group label in a panel: 13px, medium, muted, sentence case. */
export function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="mb-2 text-xs font-medium text-muted">{children}</h3>;
}

/** The Brownout mark: three bars stepping down, a supply losing power. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 18 18" aria-hidden className={cx('size-[18px] shrink-0', className)}>
      <rect x="0" y="1" width="18" height="4" fill="currentColor" />
      <rect x="0" y="7" width="12.6" height="4" fill="currentColor" />
      <rect x="0" y="13" width="7.2" height="4" fill="currentColor" />
    </svg>
  );
}

/** Formats a number compactly for labels (1.2k, 3.4M). */
export function compact(n: number, digits = 1): string {
  if (!Number.isFinite(n)) return '–';
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(digits)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(0)}k`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(digits)}k`;
  if (a >= 100 || Number.isInteger(n)) return n.toFixed(0);
  return n.toFixed(digits);
}

/** Formats milliseconds for labels (850 ms, 2.4 s). */
export function fmtMs(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  if (v >= 10_000) return `${(v / 1000).toFixed(1)} s`;
  if (v >= 1000) return `${(v / 1000).toFixed(2)} s`;
  if (v >= 10) return `${v.toFixed(0)} ms`;
  return `${v.toFixed(1)} ms`;
}

/** Formats sim time as m:ss.t */
export function fmtClock(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return `${m}:${rest.toFixed(1).padStart(4, '0')}`;
}
