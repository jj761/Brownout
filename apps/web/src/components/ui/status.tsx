// The status set (DESIGN.md): ok, warn, fail and neutral, each with its own glyph so a
// status never rests on colour alone.
import { cx } from './ui';

export type Status = 'ok' | 'warn' | 'fail' | 'neutral';

const FILL: Record<Status, string> = {
  ok: 'var(--ok)',
  warn: 'var(--warn)',
  fail: 'var(--fail)',
  neutral: 'var(--neutral)',
};

/** Text colour per status, for labels beside a glyph. */
export const STATUS_TEXT: Record<Status, string> = {
  ok: 'text-ok-ink',
  warn: 'text-warn-ink',
  fail: 'text-fail-ink',
  neutral: 'text-muted',
};

/** Border colour per status. */
export const STATUS_BORDER: Record<Status, string> = {
  ok: 'border-ok',
  warn: 'border-warn',
  fail: 'border-fail',
  neutral: 'border-line-strong',
};

/**
 * A filled status glyph: a check in a circle, a triangle with a bar, an octagon with a cross,
 * or a hollow circle. `label` names it for screen readers; without one it is decorative.
 */
export function StatusIcon({
  status,
  label,
  className,
}: {
  status: Status;
  label?: string;
  className?: string;
}) {
  const knock = 'var(--raised)';
  const fill = FILL[status];
  const a11y = label
    ? ({ role: 'img', 'aria-label': label } as const)
    : ({ 'aria-hidden': true } as const);
  return (
    <svg viewBox="0 0 18 18" className={cx('size-4 shrink-0', className)} {...a11y}>
      {label && <title>{label}</title>}
      {status === 'ok' && (
        <>
          <circle cx="9" cy="9" r="8" fill={fill} />
          <path
            d="M5.2 9.2 7.8 11.8 12.8 6.4"
            fill="none"
            stroke={knock}
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
      {status === 'warn' && (
        <>
          <path d="M9 1.5 17 16H1Z" fill={fill} />
          <path d="M9 6.5v4.2" stroke={knock} strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="9" cy="13.2" r="1.1" fill={knock} />
        </>
      )}
      {status === 'fail' && (
        <>
          <path d="M5.7 1h6.6L17 5.7v6.6L12.3 17H5.7L1 12.3V5.7Z" fill={fill} />
          <path
            d="M6.2 6.2l5.6 5.6M11.8 6.2l-5.6 5.6"
            stroke={knock}
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </>
      )}
      {status === 'neutral' && (
        <circle cx="9" cy="9" r="6.8" fill="none" stroke={fill} strokeWidth="2" />
      )}
    </svg>
  );
}

/** Utilization or fill level to a status (ok under 60%, warn under 85%, fail from 85%). */
export function levelStatus(v: number): Status {
  if (v >= 0.85) return 'fail';
  if (v >= 0.6) return 'warn';
  return 'ok';
}
