// Scenario editor: run length, traffic shape with a sparkline, request mix,
// scheduled faults, SLOs and budget. Every edit is validated with the shared schema.
import {
  maxRate,
  rateAt,
  replicaCount,
  scenarioSchema,
  type Fault,
  type Scenario,
  type ScheduledFault,
  type TrafficShape,
} from '@brownout/shared';
import { Plus, Trash2, X } from 'lucide-react';
import { useId, useState } from 'react';
import type { FieldMeta } from '../../editor/fieldMeta';
import { describeFault, ZONE_NAMES } from '../../editor/faults';
import { setPath } from '../../editor/paths';
import { editor, useEditorStore } from '../../stores/editorStore';
import { Button, SectionTitle } from '../ui/ui';
import { ConfigForm, FieldShell, firstIssue, NumberInput, SelectInput } from './fields';

const sec = { kind: 'number', unit: 's', scale: 0.001, min: 0 } as const;
const rps = { kind: 'number', unit: 'req/s', min: 0 } as const;

const RUN_FIELDS: FieldMeta[] = [
  { path: 'durationMs', label: 'Duration', ...sec, help: 'Simulated time of one run (max 600 s).' },
  {
    path: 'warmupMs',
    label: 'Warmup',
    ...sec,
    help: 'Excluded from results and SLOs (at most half the run).',
  },
];

const MIX_FIELDS: FieldMeta[] = [
  {
    path: 'traffic.readRatio',
    label: 'Reads',
    kind: 'number',
    unit: '%',
    scale: 100,
    min: 0,
    max: 100,
    help: 'Share of requests that are reads; the rest are writes.',
  },
  {
    path: 'traffic.keyspace.size',
    label: 'Keyspace',
    kind: 'number',
    integer: true,
    unit: 'keys',
    min: 1,
    help: 'Distinct keys requests are spread over.',
  },
  {
    path: 'traffic.keyspace.zipfExponent',
    label: 'Key skew (Zipf s)',
    kind: 'number',
    min: 0,
    max: 2,
    step: 0.05,
    help: '0 = uniform; around 1 = a few very hot keys.',
  },
];

const SLO_FIELDS: FieldMeta[] = [
  {
    path: 'slos.p50Ms',
    label: 'p50 latency ≤',
    kind: 'number',
    unit: 'ms',
    optional: true,
    help: 'Median of successful requests after warmup.',
  },
  {
    path: 'slos.p99Ms',
    label: 'p99 latency ≤',
    kind: 'number',
    unit: 'ms',
    optional: true,
    help: '99th percentile of successful requests.',
  },
  {
    path: 'slos.maxErrorRate',
    label: 'Error rate ≤',
    kind: 'number',
    unit: '%',
    scale: 100,
    optional: true,
    help: 'Failed / finished requests.',
  },
  {
    path: 'slos.minSuccessRatio',
    label: 'Success ratio ≥',
    kind: 'number',
    unit: '%',
    scale: 100,
    optional: true,
    help: 'Succeeded / sent requests (unfinished ones count as misses).',
  },
  {
    path: 'budgetPerHour',
    label: 'Budget ≤',
    kind: 'number',
    unit: '$/h',
    optional: true,
    help: 'Average infrastructure cost per hour.',
  },
];

const SHAPE_FIELDS: Record<TrafficShape['kind'], FieldMeta[]> = {
  constant: [
    { path: 'rps', label: 'Rate', ...rps, help: 'Requests per second, Poisson arrivals.' },
  ],
  ramp: [
    { path: 'fromRps', label: 'From', ...rps, help: 'Rate before the ramp starts.' },
    { path: 'toRps', label: 'To', ...rps, help: 'Rate after the ramp ends.' },
    { path: 'startMs', label: 'Start', ...sec, help: 'When the ramp starts.' },
    { path: 'endMs', label: 'End', ...sec, help: 'When the ramp ends.' },
  ],
  spike: [
    { path: 'baseRps', label: 'Base', ...rps, help: 'Rate outside the spike.' },
    { path: 'peakRps', label: 'Peak', ...rps, help: 'Rate during the hold.' },
    { path: 'startMs', label: 'Start', ...sec, help: 'When the ramp up starts.' },
    {
      path: 'rampMs',
      label: 'Ramp',
      ...sec,
      help: 'Time to reach the peak (and to come back down).',
    },
    { path: 'holdMs', label: 'Hold', ...sec, help: 'Time at the peak.' },
  ],
  steps: [],
  diurnal: [
    { path: 'minRps', label: 'Min', ...rps, help: 'Rate at the trough.' },
    { path: 'maxRps', label: 'Max', ...rps, help: 'Rate at the peak.' },
    { path: 'periodMs', label: 'Period', ...sec, min: 1, help: 'Length of one cycle.' },
  ],
};

const SHAPE_KINDS = [
  { value: 'constant', label: 'Constant' },
  { value: 'ramp', label: 'Ramp' },
  { value: 'spike', label: 'Spike' },
  { value: 'steps', label: 'Steps' },
  { value: 'diurnal', label: 'Diurnal' },
] as const;

function shapeFor(
  kind: TrafficShape['kind'],
  prev: TrafficShape,
  durationMs: number,
): TrafficShape {
  const r = Math.max(1, Math.round(maxRate(prev)));
  switch (kind) {
    case 'constant':
      return { kind, rps: r };
    case 'ramp':
      return { kind, fromRps: Math.round(r / 10), toRps: r, startMs: 0, endMs: durationMs };
    case 'spike':
      return {
        kind,
        baseRps: r,
        peakRps: r * 5,
        startMs: Math.round(durationMs / 3),
        rampMs: 1000,
        holdMs: 10_000,
      };
    case 'steps':
      return {
        kind,
        steps: [
          { atMs: 0, rps: r },
          { atMs: Math.round(durationMs / 2), rps: r * 2 },
        ],
      };
    case 'diurnal':
      return { kind, minRps: Math.round(r / 4), maxRps: r, periodMs: durationMs };
  }
}

/** Validates and stores a scenario edit; returns an error message or null. */
function commitScenario(next: Scenario, path: string, key = path): string | null {
  const res = scenarioSchema.safeParse(next);
  if (!res.success) return firstIssue(res.error, path);
  editor().setScenario(next, `scenario:${key}`);
  return null;
}

/** Drops empty objective entries so `slos: {}` never lingers. */
function tidy(s: Scenario): Scenario {
  const out = { ...s };
  if (out.slos) {
    const slos = Object.fromEntries(Object.entries(out.slos).filter(([, v]) => v !== undefined));
    if (Object.keys(slos).length === 0) delete out.slos;
    else out.slos = slos;
  }
  if (out.budgetPerHour === undefined) delete out.budgetPerHour;
  return out;
}

export function ScenarioInspector() {
  const scenario = useEditorStore((s) => s.scenario);
  // A challenge's scenario is what submissions are judged on: it cannot change.
  const readOnly = useEditorStore((s) => s.readOnly || s.challenge !== null);
  const inChallenge = useEditorStore((s) => s.challenge !== null);
  const shape = scenario.traffic.shape;
  const edit = (path: string, value: unknown) =>
    commitScenario(tidy(setPath(scenario, path, value)), path);
  const editShape = (path: string, value: unknown) =>
    commitScenario(setPath(scenario, `traffic.shape.${path}`, value), `traffic.shape.${path}`);
  const kindId = useId();
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-base font-medium">Scenario</h2>
        <p className="mt-1 text-xs text-muted">
          What the system faces: traffic, faults and the objectives it must meet. Select a node or
          connection to edit it instead.
        </p>
        {inChallenge && (
          <p className="mt-3 border-l-2 border-action py-0.5 pl-3 text-xs">
            Fixed by the challenge: every submission is judged on this scenario.
          </p>
        )}
      </div>
      <section>
        <SectionTitle>Run</SectionTitle>
        <ConfigForm
          fields={RUN_FIELDS}
          config={scenario as unknown as Record<string, unknown>}
          onEdit={edit}
          disabled={readOnly}
        />
      </section>
      <section className="space-y-3">
        <SectionTitle>Traffic</SectionTitle>
        <Sparkline shape={shape} durationMs={scenario.durationMs} />
        <FieldShell id={kindId} label="Shape">
          <SelectInput
            id={kindId}
            value={shape.kind}
            options={SHAPE_KINDS}
            disabled={readOnly}
            onCommit={(k) =>
              commitScenario(
                setPath(
                  scenario,
                  'traffic.shape',
                  shapeFor(k as TrafficShape['kind'], shape, scenario.durationMs),
                ),
                'traffic.shape',
              )
            }
          />
        </FieldShell>
        {shape.kind === 'steps' ? (
          <StepsEditor shape={shape} scenario={scenario} disabled={readOnly} />
        ) : (
          <ConfigForm
            key={shape.kind}
            fields={SHAPE_FIELDS[shape.kind]}
            config={shape as unknown as Record<string, unknown>}
            onEdit={editShape}
            disabled={readOnly}
          />
        )}
        <ConfigForm
          fields={MIX_FIELDS}
          config={scenario as unknown as Record<string, unknown>}
          onEdit={edit}
          disabled={readOnly}
        />
      </section>
      <FaultsEditor scenario={scenario} disabled={readOnly} />
      <section>
        <SectionTitle>Objectives</SectionTitle>
        <ConfigForm
          fields={SLO_FIELDS}
          config={scenario as unknown as Record<string, unknown>}
          onEdit={edit}
          disabled={readOnly}
        />
      </section>
    </div>
  );
}

function StepsEditor({
  shape,
  scenario,
  disabled,
}: {
  shape: Extract<TrafficShape, { kind: 'steps' }>;
  scenario: Scenario;
  disabled: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const setSteps = (steps: { atMs: number; rps: number }[]) => {
    const err = commitScenario(
      setPath(scenario, 'traffic.shape.steps', steps),
      'traffic.shape.steps',
    );
    setError(err);
    return err;
  };
  return (
    <div className="space-y-1.5">
      {shape.steps.map((st, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <NumberInput
            ariaLabel={`Step ${i + 1} time`}
            value={st.atMs}
            scale={0.001}
            unit="s"
            disabled={disabled}
            onError={setError}
            onCommit={(v) =>
              setSteps(shape.steps.map((x, j) => (j === i ? { ...x, atMs: v as number } : x)))
            }
          />
          <NumberInput
            ariaLabel={`Step ${i + 1} rate`}
            value={st.rps}
            unit="req/s"
            disabled={disabled}
            onError={setError}
            onCommit={(v) =>
              setSteps(shape.steps.map((x, j) => (j === i ? { ...x, rps: v as number } : x)))
            }
          />
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Remove step ${i + 1}`}
            disabled={disabled || shape.steps.length === 1}
            onClick={() => setSteps(shape.steps.filter((_, j) => j !== i))}
          >
            <X className="size-3.5" aria-hidden />
          </Button>
        </div>
      ))}
      <Button
        size="sm"
        disabled={disabled || shape.steps.length >= 50}
        onClick={() => {
          const last = shape.steps[shape.steps.length - 1]!;
          setSteps([
            ...shape.steps,
            { atMs: Math.min(scenario.durationMs, last.atMs + 10_000), rps: last.rps },
          ]);
        }}
      >
        <Plus className="size-3.5" aria-hidden /> Add step
      </Button>
      {error && (
        <p role="alert" className="text-xs font-medium text-fail-ink">
          {error}
        </p>
      )}
    </div>
  );
}

/** Traffic rate over the run, sampled at 120 points. */
export function Sparkline({ shape, durationMs }: { shape: TrafficShape; durationMs: number }) {
  const W = 280;
  const H = 48;
  const N = 120;
  const peak = Math.max(1e-9, maxRate(shape));
  const pts: string[] = [];
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * durationMs;
    const y = H - 2 - (rateAt(shape, t) / peak) * (H - 6);
    pts.push(`${((i / N) * W).toFixed(1)},${y.toFixed(1)}`);
  }
  return (
    <figure className="rounded-md border border-line bg-raised p-2">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-12 w-full"
        role="img"
        aria-label="Traffic rate over time"
      >
        <polyline
          points={`0,${H} ${pts.join(' ')} ${W},${H}`}
          fill="color-mix(in oklab, var(--action) 12%, transparent)"
          stroke="none"
        />
        <polyline points={pts.join(' ')} fill="none" stroke="var(--action)" strokeWidth="1.5" />
      </svg>
      <figcaption className="mt-1 flex justify-between text-xs text-muted tabular-nums">
        <span>0 s</span>
        <span>peak {Math.round(peak).toLocaleString()} req/s</span>
        <span>{durationMs / 1000} s</span>
      </figcaption>
    </figure>
  );
}

const FAULT_KINDS = [
  { value: 'crash', label: 'Crash' },
  { value: 'hang', label: 'Hang' },
  { value: 'slow', label: 'Slow' },
  { value: 'errorRate', label: 'Error rate' },
  { value: 'partition', label: 'Partition' },
  { value: 'zoneOutage', label: 'Zone outage' },
] as const;

function FaultsEditor({ scenario, disabled }: { scenario: Scenario; disabled: boolean }) {
  const design = useEditorStore((s) => s.design);
  const [adding, setAdding] = useState(false);
  const remove = (i: number) =>
    commitScenario({ ...scenario, faults: scenario.faults.filter((_, j) => j !== i) }, 'faults');
  return (
    <section className="space-y-2">
      <SectionTitle>Scheduled faults</SectionTitle>
      {scenario.faults.length === 0 && !adding && (
        <p className="text-xs text-muted">
          None. Add one here, or inject faults live while the run plays.
        </p>
      )}
      <ul className="space-y-1">
        {scenario.faults.map((f, i) => (
          <li key={i} className="flex min-h-8 items-center gap-2 border-b border-line text-xs">
            <span className="min-w-0 flex-1 truncate">{describeFault(f.fault, design)}</span>
            <span className="shrink-0 text-muted tabular-nums">
              {f.atMs / 1000}s{f.durationMs !== undefined ? ` +${f.durationMs / 1000}s` : ' →'}
            </span>
            {!disabled && (
              <button
                type="button"
                aria-label="Remove fault"
                className="grid size-7 place-items-center rounded-sm text-muted transition-colors duration-150 hover:bg-ink/5 hover:text-ink"
                onClick={() => remove(i)}
              >
                <Trash2 className="size-3.5" aria-hidden />
              </button>
            )}
          </li>
        ))}
      </ul>
      {adding ? (
        <AddFault scenario={scenario} onDone={() => setAdding(false)} />
      ) : (
        !disabled && (
          <Button size="sm" disabled={design.nodes.length < 2} onClick={() => setAdding(true)}>
            <Plus className="size-3.5" aria-hidden /> Add fault
          </Button>
        )
      )}
    </section>
  );
}

function AddFault({ scenario, onDone }: { scenario: Scenario; onDone: () => void }) {
  const design = useEditorStore((s) => s.design);
  const targets = design.nodes.filter((n) => n.type !== 'client');
  const [kind, setKind] = useState<Fault['kind']>('crash');
  const [nodeId, setNodeId] = useState(targets[0]?.id ?? '');
  const [edgeId, setEdgeId] = useState(design.edges[0]?.id ?? '');
  const [replica, setReplica] = useState<number | 'all'>(0);
  const [multiplier, setMultiplier] = useState(5);
  const [fraction, setFraction] = useState(0.2);
  const [zone, setZone] = useState<0 | 1 | 2>(0);
  const [atMs, setAtMs] = useState(Math.round(scenario.durationMs / 3));
  const [durationMs, setDurationMs] = useState<number | undefined>(10_000);
  const [error, setError] = useState<string | null>(null);
  const node = design.nodes.find((n) => n.id === nodeId);
  const reps = node ? replicaCount(node) : 1;

  const build = (): Fault => {
    switch (kind) {
      case 'crash':
      case 'hang':
        return { kind, nodeId, replica };
      case 'slow':
        return { kind, nodeId, replica, multiplier };
      case 'errorRate':
        return { kind, nodeId, fraction };
      case 'partition':
        return { kind, edgeId };
      case 'zoneOutage':
        return { kind, zone };
    }
  };
  const add = () => {
    const f: ScheduledFault =
      durationMs === undefined ? { atMs, fault: build() } : { atMs, durationMs, fault: build() };
    const err = commitScenario(
      { ...scenario, faults: [...scenario.faults, f] },
      'faults',
      `faults:${scenario.faults.length}`,
    );
    setError(err);
    if (err === null) onDone();
  };
  const edgeLabel = (id: string) => {
    const e = design.edges.find((x) => x.id === id)!;
    const name = (nid: string) => design.nodes.find((n) => n.id === nid)?.name ?? nid;
    return `${name(e.source)} → ${name(e.target)}`;
  };
  const row = 'grid grid-cols-[5rem_1fr] items-center gap-2 text-xs text-muted';
  return (
    <div className="space-y-2 rounded-md border border-line-strong bg-raised p-3">
      <div className={row}>
        Kind
        <SelectInput
          ariaLabel="Fault kind"
          value={kind}
          options={FAULT_KINDS}
          onCommit={(v) => (setKind(v as Fault['kind']), null)}
        />
      </div>
      {(kind === 'crash' || kind === 'hang' || kind === 'slow' || kind === 'errorRate') && (
        <div className={row}>
          Node
          <SelectInput
            ariaLabel="Fault node"
            value={nodeId}
            options={targets.map((n) => ({ value: n.id, label: n.name }))}
            onCommit={(v) => (setNodeId(String(v)), setReplica(0), null)}
          />
        </div>
      )}
      {(kind === 'crash' || kind === 'hang' || kind === 'slow') && (
        <div className={row}>
          Replica
          <SelectInput
            ariaLabel="Fault replica"
            value={replica}
            options={[
              ...Array.from({ length: reps }, (_, i) => ({ value: i, label: `replica ${i}` })),
              { value: 'all', label: 'all replicas' },
            ]}
            onCommit={(v) => (setReplica(v as number | 'all'), null)}
          />
        </div>
      )}
      {kind === 'slow' && (
        <div className={row}>
          Multiplier
          <NumberInput
            ariaLabel="Slowdown multiplier"
            value={multiplier}
            unit="×"
            onCommit={(v) => (setMultiplier(v as number), null)}
          />
        </div>
      )}
      {kind === 'errorRate' && (
        <div className={row}>
          Errors
          <NumberInput
            ariaLabel="Error fraction"
            value={fraction}
            scale={100}
            unit="%"
            onCommit={(v) => (setFraction(v as number), null)}
          />
        </div>
      )}
      {kind === 'partition' && (
        <div className={row}>
          Edge
          <SelectInput
            ariaLabel="Partitioned edge"
            value={edgeId}
            options={design.edges.map((e) => ({ value: e.id, label: edgeLabel(e.id) }))}
            onCommit={(v) => (setEdgeId(String(v)), null)}
          />
        </div>
      )}
      {kind === 'zoneOutage' && (
        <div className={row}>
          Zone
          <SelectInput
            ariaLabel="Zone"
            value={zone}
            options={ZONE_NAMES.map((z, i) => ({ value: i, label: `Zone ${z}` }))}
            onCommit={(v) => (setZone(v as 0 | 1 | 2), null)}
          />
        </div>
      )}
      <div className={row}>
        At
        <NumberInput
          ariaLabel="Fault start"
          value={atMs}
          scale={0.001}
          unit="s"
          onCommit={(v) => (setAtMs(v as number), null)}
        />
      </div>
      <div className={row}>
        For
        <NumberInput
          ariaLabel="Fault duration"
          value={durationMs}
          scale={0.001}
          unit="s"
          optional
          onCommit={(v) => (setDurationMs(v as number | undefined), null)}
        />
      </div>
      {error && (
        <p role="alert" className="text-xs font-medium text-fail-ink">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button size="sm" variant="primary" onClick={add}>
          Add
        </Button>
      </div>
    </div>
  );
}
