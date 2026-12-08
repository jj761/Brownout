// Inspector inputs. Every input commits through a callback that validates the whole
// config with the shared schemas and returns an error message, or null on success.
import { RETRYABLE_STATUSES, type Dist } from '@brownout/shared';
import { useId, useState, type ReactNode } from 'react';
import { STATUS_LABELS, type FieldMeta } from '../../editor/fieldMeta';
import { getPath } from '../../editor/paths';
import { cx } from '../ui/ui';

/** The message of the first zod issue, preferring one at or under `path`. */
export function firstIssue(
  err: { issues: readonly { path: readonly PropertyKey[]; message: string }[] },
  path: string,
): string {
  const under = err.issues.find((i) => i.path.join('.').startsWith(path));
  return (under ?? err.issues[0])?.message ?? 'Invalid value';
}

/** Commits a value; returns an error message if it was rejected. */
export type Commit = (value: unknown) => string | null;

const inputCls =
  'h-8 w-full min-w-0 rounded-md border border-zinc-700 bg-zinc-900 px-2 font-mono text-sm text-zinc-100 outline-none focus:border-amber-500 disabled:text-zinc-500';

function fmt(v: number): string {
  return String(Number(v.toFixed(6)));
}

export function FieldShell({
  id,
  label,
  help,
  error,
  children,
}: {
  id: string;
  label: string;
  help?: string | undefined;
  error?: string | null | undefined;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-zinc-300">
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      ) : help ? (
        <p className="text-[11px] leading-snug text-zinc-500">{help}</p>
      ) : null}
    </div>
  );
}

/** Number input: keeps the typed text while focused, commits whenever it parses. */
export function NumberInput({
  id,
  value,
  onCommit,
  onError,
  unit,
  scale = 1,
  integer,
  step,
  optional,
  disabled,
  ariaLabel,
}: {
  id?: string;
  value: number | undefined;
  onCommit: Commit;
  onError?: (msg: string | null) => void;
  unit?: string | undefined;
  scale?: number | undefined;
  integer?: boolean | undefined;
  step?: number | undefined;
  optional?: boolean;
  disabled?: boolean | undefined;
  ariaLabel?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value === undefined ? '' : fmt(value * scale));
  const change = (text: string) => {
    setDraft(text);
    if (text.trim() === '') {
      onError?.(optional ? onCommit(undefined) : 'Enter a number');
      return;
    }
    const n = Number(text);
    if (!Number.isFinite(n)) return onError?.('Enter a number');
    if (integer && !Number.isInteger(n)) return onError?.('Enter a whole number');
    onError?.(onCommit(n / scale));
  };
  return (
    <div className="flex items-center gap-1.5">
      <input
        id={id}
        aria-label={ariaLabel}
        className={inputCls}
        inputMode="decimal"
        type="text"
        value={shown}
        step={step}
        disabled={disabled}
        placeholder={optional ? 'none' : undefined}
        onChange={(e) => change(e.target.value)}
        onBlur={() => {
          setDraft(null);
          onError?.(null);
        }}
      />
      {unit && <span className="shrink-0 text-xs text-zinc-500">{unit}</span>}
    </div>
  );
}

export function SelectInput({
  id,
  value,
  options,
  onCommit,
  disabled,
  ariaLabel,
}: {
  id?: string;
  value: string | number;
  options: readonly { value: string | number; label: string }[];
  onCommit: Commit;
  disabled?: boolean | undefined;
  ariaLabel?: string;
}) {
  return (
    <select
      id={id}
      aria-label={ariaLabel}
      className={cx(inputCls, 'font-sans')}
      value={String(value)}
      disabled={disabled}
      onChange={(e) => {
        const opt = options.find((o) => String(o.value) === e.target.value);
        if (opt) onCommit(opt.value);
      }}
    >
      {options.map((o) => (
        <option key={String(o.value)} value={String(o.value)}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Toggle({
  id,
  checked,
  onCommit,
  disabled,
  label,
}: {
  id?: string;
  checked: boolean;
  onCommit: Commit;
  disabled?: boolean | undefined;
  label?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onCommit(!checked)}
      className={cx(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50',
        checked ? 'bg-amber-500' : 'bg-zinc-700',
      )}
    >
      <span
        className={cx(
          'inline-block size-4 rounded-full bg-white shadow transition-transform',
          checked ? 'translate-x-4.5' : 'translate-x-0.5',
        )}
      />
    </button>
  );
}

const DIST_KINDS = [
  { value: 'lognormal', label: 'Lognormal (mean, p99)' },
  { value: 'exponential', label: 'Exponential (mean)' },
  { value: 'deterministic', label: 'Fixed' },
] as const;

function distMean(d: Dist): number {
  return d.kind === 'deterministic' ? d.valueMs : d.meanMs;
}

export function DistInput({
  id,
  value,
  onCommit,
  onError,
  disabled,
}: {
  id: string;
  value: Dist;
  onCommit: Commit;
  onError: (msg: string | null) => void;
  disabled?: boolean | undefined;
}) {
  const switchKind = (kind: unknown) => {
    const m = distMean(value) || 1;
    const next: Dist =
      kind === 'exponential'
        ? { kind: 'exponential', meanMs: m }
        : kind === 'deterministic'
          ? { kind: 'deterministic', valueMs: m }
          : { kind: 'lognormal', meanMs: m, p99Ms: m * 4 };
    return onCommit(next);
  };
  return (
    <div className="space-y-1.5">
      <SelectInput
        id={id}
        value={value.kind}
        options={DIST_KINDS}
        onCommit={switchKind}
        disabled={disabled}
      />
      <div className="flex gap-2">
        {value.kind === 'deterministic' ? (
          <NumberInput
            ariaLabel="Value"
            value={value.valueMs}
            unit="ms"
            disabled={disabled}
            onError={onError}
            onCommit={(v) => onCommit({ ...value, valueMs: v })}
          />
        ) : (
          <NumberInput
            ariaLabel="Mean"
            value={value.meanMs}
            unit="ms mean"
            disabled={disabled}
            onError={onError}
            onCommit={(v) => onCommit({ ...value, meanMs: v })}
          />
        )}
        {value.kind === 'lognormal' && (
          <NumberInput
            ariaLabel="p99"
            value={value.p99Ms}
            unit="ms p99"
            disabled={disabled}
            onError={onError}
            onCommit={(v) => onCommit({ ...value, p99Ms: v })}
          />
        )}
      </div>
    </div>
  );
}

export function StatusesInput({
  value,
  onCommit,
  disabled,
}: {
  value: readonly string[];
  onCommit: Commit;
  disabled?: boolean | undefined;
}) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-1">
      {RETRYABLE_STATUSES.map((s) => (
        <label key={s} className="flex items-center gap-1.5 text-xs text-zinc-300">
          <input
            type="checkbox"
            className="accent-amber-500"
            checked={value.includes(s)}
            disabled={disabled}
            onChange={(e) =>
              onCommit(
                e.target.checked
                  ? RETRYABLE_STATUSES.filter((x) => x === s || value.includes(x))
                  : value.filter((x) => x !== s),
              )
            }
          />
          {STATUS_LABELS[s]}
        </label>
      ))}
    </div>
  );
}

/** One field from a FieldMeta descriptor. */
export function MetaField({
  field,
  config,
  onEdit,
  disabled,
}: {
  field: FieldMeta;
  config: Record<string, unknown>;
  onEdit: (path: string, value: unknown) => string | null;
  disabled?: boolean | undefined;
}) {
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const value = getPath(config, field.path);
  const commit: Commit = (v) => {
    const err = onEdit(field.path, v);
    setError(err);
    return err;
  };
  let input: ReactNode;
  switch (field.kind) {
    case 'number':
      input = (
        <NumberInput
          id={id}
          value={value as number}
          unit={field.unit}
          scale={field.scale}
          integer={field.integer}
          step={field.step}
          optional={field.optional === true}
          disabled={disabled}
          onCommit={(v) => onEdit(field.path, v)}
          onError={setError}
        />
      );
      break;
    case 'select':
      input = (
        <SelectInput
          id={id}
          value={value as string}
          options={field.options}
          onCommit={commit}
          disabled={disabled}
        />
      );
      break;
    case 'toggle':
      return (
        <div className="flex items-start justify-between gap-3">
          <div>
            <label htmlFor={id} className="block text-xs font-medium text-zinc-300">
              {field.label}
            </label>
            {error ? (
              <p role="alert" className="text-xs text-red-400">
                {error}
              </p>
            ) : (
              <p className="text-[11px] leading-snug text-zinc-500">{field.help}</p>
            )}
          </div>
          <Toggle id={id} checked={value === true} onCommit={commit} disabled={disabled} />
        </div>
      );
    case 'dist':
      input = (
        <DistInput
          id={id}
          value={value as Dist}
          onCommit={commit}
          onError={setError}
          disabled={disabled}
        />
      );
      break;
    case 'statuses':
      input = <StatusesInput value={value as string[]} onCommit={commit} disabled={disabled} />;
      break;
  }
  return (
    <FieldShell id={id} label={field.label} help={field.help} error={error}>
      {input}
    </FieldShell>
  );
}

/** Renders fields, with `advanced` ones in a collapsible section. */
const LOCKED_HELP = 'Fixed by the challenge.';

export function ConfigForm({
  fields,
  config,
  onEdit,
  disabled,
  locked = [],
}: {
  fields: FieldMeta[];
  config: Record<string, unknown>;
  onEdit: (path: string, value: unknown) => string | null;
  disabled?: boolean | undefined;
  /** Paths fixed by a challenge: shown, but not editable. */
  locked?: readonly string[];
}) {
  const visible = fields
    .filter((f) => f.showIf === undefined || f.showIf(config))
    .map((f) => (locked.includes(f.path) ? { ...f, help: LOCKED_HELP, locked: true } : f));
  const basic = visible.filter((f) => !f.advanced);
  const advanced = visible.filter((f) => f.advanced);
  return (
    <div className="space-y-3">
      {basic.map((f) => (
        <MetaField
          key={f.path}
          field={f}
          config={config}
          onEdit={onEdit}
          disabled={disabled || 'locked' in f}
        />
      ))}
      {advanced.length > 0 && (
        <details className="group rounded-lg border border-zinc-800 px-3 py-2">
          <summary className="cursor-pointer text-xs font-medium text-zinc-400 select-none">
            Advanced
          </summary>
          <div className="mt-3 space-y-3">
            {advanced.map((f) => (
              <MetaField
                key={f.path}
                field={f}
                config={config}
                onEdit={onEdit}
                disabled={disabled || 'locked' in f}
              />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
