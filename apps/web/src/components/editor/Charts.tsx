// Run charts: latency p50/p99 on a log axis, throughput stacked by
// outcome, and the selected node's utilization and queue. uPlot instances are created
// once and fed with setData at ~10 Hz from the non-reactive frame store. Colours come from
// the theme's variables; a theme switch rebuilds the plots.
import { useEffect, useRef } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { faultTag } from '../../editor/faults';
import { useController } from '../../sim/context';
import type { SimController } from '../../sim/SimController';
import { useEditorStore } from '../../stores/editorStore';
import { useRunStore } from '../../stores/runStore';
import { cx, fmtMs } from '../ui/ui';

/** Sliding window shown while the run plays. */
const WINDOW_MS = 60_000;
const REFRESH_MS = 100;

const FONT = '"Reddit Sans Variable", "Reddit Sans", system-ui, sans-serif';

/** The theme's colours, read when a plot is built. */
interface Theme {
  ink: string;
  muted: string;
  raised: string;
  action: string;
  ok: string;
  warn: string;
  fail: string;
  neutral: string;
}

function readTheme(): Theme {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim() || '#808080';
  return {
    ink: v('--ink'),
    muted: v('--muted'),
    raised: v('--raised'),
    action: v('--action'),
    ok: v('--ok'),
    warn: v('--warn'),
    fail: v('--fail'),
    neutral: v('--neutral'),
  };
}

/** `#rrggbb` at an alpha, for canvas strokes and fills. */
function alpha(hex: string, a: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return hex;
  return `rgba(${parseInt(m[1]!, 16)}, ${parseInt(m[2]!, 16)}, ${parseInt(m[3]!, 16)}, ${a})`;
}

/** A colour at an alpha, crossed by the 45° hatch that marks failures besides colour. */
function hatchFill(color: string, a: number, knock: string) {
  let pattern: CanvasPattern | null = null;
  return (u: uPlot) => {
    if (pattern) return pattern;
    const d = devicePixelRatio;
    const tile = document.createElement('canvas');
    tile.width = tile.height = Math.round(6 * d);
    const c = tile.getContext('2d')!;
    c.fillStyle = alpha(color, a);
    c.fillRect(0, 0, tile.width, tile.height);
    c.strokeStyle = alpha(knock, 0.55);
    c.lineWidth = 1.5 * d;
    c.beginPath();
    for (const o of [-tile.width, 0, tile.width]) {
      c.moveTo(o, tile.height);
      c.lineTo(o + tile.width, 0);
    }
    c.stroke();
    pattern = u.ctx.createPattern(tile, 'repeat');
    return pattern ?? alpha(color, a);
  };
}

const axis = (t: Theme): uPlot.Axis => ({
  stroke: t.muted,
  grid: { stroke: alpha(t.ink, 0.08), width: 1 },
  ticks: { stroke: alpha(t.ink, 0.12), width: 1 },
  font: `13px ${FONT}`,
});

type Build = (width: number, height: number, t: Theme) => uPlot.Options;
type GetData = (ctrl: SimController) => uPlot.AlignedData | null;
/** Text for the header readout, from the frame on screen (the scrub frame or the last). */
type Readout = (ctrl: SimController) => string;

/** Frames to plot: the last minute while live, the whole run when done. */
function range(ctrl: SimController): [number, number] | null {
  const f = ctrl.frames;
  if (f.count === 0) return null;
  const last = f.count - 1;
  if (useRunStore.getState().status === 'done') return [0, last];
  const first = f.indexAt(f.tEnd(last) - WINDOW_MS) + 1;
  return [first, last];
}

/** Draws fault start (dashed) markers and the scrub cursor. */
function markers(ctrl: SimController, t: Theme) {
  return (u: uPlot) => {
    const run = ctrl.run;
    if (run === null) return;
    const ctx = u.ctx;
    const { top, height } = u.bbox;
    const st = useRunStore.getState();
    const marks = [
      ...run.scenario.faults.map((f) => ({ t: f.atMs, tag: faultTag(f.fault) })),
      ...st.injected.map((f) => ({ t: f.atMs, tag: faultTag(f.fault) })),
    ];
    ctx.save();
    ctx.font = `500 ${13 * devicePixelRatio}px ${FONT}`;
    for (const m of marks) {
      const x = u.valToPos(m.t / 1000, 'x', true);
      if (x < u.bbox.left || x > u.bbox.left + u.bbox.width) continue;
      ctx.strokeStyle = t.fail;
      ctx.lineWidth = devicePixelRatio;
      ctx.setLineDash([4 * devicePixelRatio, 3 * devicePixelRatio]);
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, top + height);
      ctx.stroke();
      ctx.fillStyle = t.fail;
      ctx.fillText(m.tag, x + 4 * devicePixelRatio, top + 14 * devicePixelRatio);
    }
    if (st.viewTime !== null) {
      const x = u.valToPos(st.viewTime / 1000, 'x', true);
      ctx.setLineDash([]);
      ctx.strokeStyle = t.ink;
      ctx.lineWidth = 1.5 * devicePixelRatio;
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, top + height);
      ctx.stroke();
    }
    ctx.restore();
  };
}

function Chart({
  title,
  legend,
  build,
  getData,
  readout,
  empty,
}: {
  title: string;
  /** Shown over the plot when there is nothing to draw yet. */
  empty?: string | undefined;
  legend: { label: string; color: string; hatch?: boolean }[];
  build: Build;
  getData: GetData;
  readout?: Readout;
}) {
  const ctrl = useController();
  const box = useRef<HTMLDivElement>(null);
  const readoutEl = useRef<HTMLSpanElement>(null);
  const buildRef = useRef(build);
  const getRef = useRef(getData);
  const readoutRef = useRef(readout);
  useEffect(() => {
    buildRef.current = build;
    getRef.current = getData;
    readoutRef.current = readout;
  });

  useEffect(() => {
    const el = box.current!;
    let u: uPlot;
    let empty: uPlot.AlignedData;
    let lastKey = '';
    const create = () => {
      const r = el.getBoundingClientRect();
      const t = readTheme();
      const opts = buildRef.current(Math.max(100, r.width), Math.max(60, r.height), t);
      opts.hooks = { ...opts.hooks, draw: [markers(ctrl, t)] };
      empty = opts.series.map(() => []) as unknown as uPlot.AlignedData;
      u = new uPlot(opts, empty, el);
      lastKey = '';
    };
    create();
    // A theme switch changes every colour: rebuild the plot, the next tick refills it.
    const themeWatch = new MutationObserver(() => {
      u.destroy();
      create();
    });
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    const ro = new ResizeObserver(() => {
      const b = el.getBoundingClientRect();
      u.setSize({ width: Math.max(100, b.width), height: Math.max(60, b.height) });
    });
    ro.observe(el);
    const timer = setInterval(() => {
      const st = useRunStore.getState();
      const key = `${ctrl.frames.count}|${st.viewTime}|${st.status}|${st.injected.length}|${useEditorStore.getState().selection?.id}`;
      if (key === lastKey) return;
      lastKey = key;
      const data = getRef.current(ctrl);
      u.setData(data ?? empty, true);
      el.dataset.points = String(data?.[0].length ?? 0);
      // Written straight to the DOM: no React render at the refresh rate.
      if (readoutEl.current && readoutRef.current)
        readoutEl.current.textContent = readoutRef.current(ctrl);
    }, REFRESH_MS);
    return () => {
      clearInterval(timer);
      ro.disconnect();
      themeWatch.disconnect();
      u.destroy();
    };
  }, [ctrl]);

  return (
    <figure className="flex min-w-0 flex-1 flex-col px-3 pt-2 pb-1">
      <figcaption className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
        <span className="max-w-full truncate text-sm font-medium">{title}</span>
        {readout && (
          <span
            ref={readoutEl}
            className="text-sm font-medium tabular-nums"
            data-testid={`readout-${title}`}
          />
        )}
        <span className="flex basis-full flex-wrap gap-x-3 gap-y-0.5 text-muted">
          {legend.map((l) => (
            <span key={l.label} className="flex items-center gap-1.5">
              <span
                className={cx('inline-block h-2.5 w-3', l.hatch && 'hatch')}
                style={{ backgroundColor: l.color }}
                aria-hidden
              />
              {l.label}
            </span>
          ))}
        </span>
      </figcaption>
      <div ref={box} className="relative min-h-0 flex-1" data-testid={`chart-${title}`}>
        {empty && (
          <p className="pointer-events-none absolute inset-0 z-10 grid place-items-center px-4 text-center text-xs text-muted">
            <span className="bg-bg px-2 py-1">{empty}</span>
          </p>
        )}
      </div>
    </figure>
  );
}

const xAxis = (t: Theme): uPlot.Axis => ({
  ...axis(t),
  values: (_u, v) => v.map((x) => `${x}s`),
});

const base = (width: number, height: number, t: Theme): Omit<uPlot.Options, 'series'> => ({
  width,
  height,
  legend: { show: false },
  cursor: { drag: { x: false, y: false }, points: { show: false } },
  axes: [xAxis(t), { ...axis(t), size: 52 }],
  scales: { x: { time: false } },
});

/** Labels only 1-2-5 steps on the log latency axis, so labels never overlap. */
function logLabel(v: number): string {
  if (!(v > 0)) return '';
  const m = v / 10 ** Math.floor(Math.log10(v) + 1e-9);
  if (Math.abs(m - 1) > 1e-6 && Math.abs(m - 2) > 1e-6 && Math.abs(m - 5) > 1e-6) return '';
  return v >= 1000 ? `${v / 1000}s` : `${+v.toPrecision(3)}ms`;
}

const num = (v: number) => (Number.isFinite(v) && v > 0 ? v : null);

const latencyData: GetData = (ctrl) => {
  const r = range(ctrl);
  if (!r) return null;
  const f = ctrl.frames;
  const xs: number[] = [];
  const p50: (number | null)[] = [];
  const p99: (number | null)[] = [];
  for (let i = r[0]; i <= r[1]; i++) {
    xs.push(f.tEnd(i) / 1000);
    p50.push(num(f.global(i, 'p50')));
    p99.push(num(f.global(i, 'p99')));
  }
  return [xs, p50, p99];
};

/** Index of the frame on screen: the scrub position, else the latest frame. */
function shownFrame(ctrl: SimController): number {
  const f = ctrl.frames;
  const vt = useRunStore.getState().viewTime;
  return vt === null ? f.count - 1 : Math.max(0, Math.min(f.count - 1, f.indexAt(vt)));
}

const latencyReadout: Readout = (ctrl) => {
  if (ctrl.frames.count === 0) return '';
  const i = shownFrame(ctrl);
  const p99 = ctrl.frames.global(i, 'p99');
  return `p99 ${fmtMs(p99 > 0 ? p99 : null)}`;
};

/** Outcome layers, bottom up. Failures are hatched; rejections in a lighter fail tone. */
const LAYERS = [
  { label: 'ok', color: 'ok', a: 0.8, hatch: false, fields: ['rootsOk'] },
  { label: 'timeout', color: 'warn', a: 0.85, hatch: false, fields: ['timeouts'] },
  { label: 'rejected', color: 'fail', a: 0.55, hatch: true, fields: ['rejected'] },
  { label: 'unavailable', color: 'fail', a: 1, hatch: true, fields: ['unavailable'] },
  {
    label: 'other',
    color: 'neutral',
    a: 0.8,
    hatch: false,
    fields: ['errors', 'circuitOpen', 'rateLimited'],
  },
] as const;

const throughputData: GetData = (ctrl) => {
  const r = range(ctrl);
  if (!r) return null;
  const f = ctrl.frames;
  const xs: number[] = [];
  const layers: number[][] = LAYERS.map(() => []);
  for (let i = r[0]; i <= r[1]; i++) {
    xs.push(f.tEnd(i) / 1000);
    const per = 1000 / Math.max(1e-9, f.span(i));
    let acc = 0;
    LAYERS.forEach((l, k) => {
      for (const field of l.fields) acc += f.global(i, field) * per;
      layers[k]!.push(acc);
    });
  }
  // Largest (cumulative) first, so each smaller layer paints over it: a stacked area.
  return [xs, ...layers.slice().reverse()];
};

const nodeData: GetData = (ctrl) => {
  const r = range(ctrl);
  const sel = useEditorStore.getState().selection;
  const n = sel?.kind === 'node' ? ctrl.nodeIndex.get(sel.id) : undefined;
  if (!r || n === undefined) return null;
  const f = ctrl.frames;
  const xs: number[] = [];
  const util: number[] = [];
  const queue: number[] = [];
  for (let i = r[0]; i <= r[1]; i++) {
    xs.push(f.tEnd(i) / 1000);
    util.push(f.node(i, n, 'utilization') * 100);
    queue.push(f.node(i, n, 'queueLen'));
  }
  return [xs, util, queue];
};

export function Charts() {
  const selected = useEditorStore((s) =>
    s.selection?.kind === 'node'
      ? s.design.nodes.find((n) => n.id === s.selection!.id)?.name
      : undefined,
  );
  return (
    <div className="flex h-full divide-x divide-line max-lg:overflow-x-auto max-lg:*:min-w-[300px]">
      <Chart
        title="Latency"
        legend={[
          { label: 'p50', color: 'var(--neutral)' },
          { label: 'p99', color: 'var(--action)' },
        ]}
        build={(w, h, t) => ({
          ...base(w, h, t),
          scales: { x: { time: false }, y: { distr: 3 } },
          axes: [xAxis(t), { ...axis(t), size: 60, values: (_u, v) => v.map(logLabel) }],
          series: [
            {},
            { label: 'p50', stroke: t.neutral, width: 1.5, spanGaps: false },
            { label: 'p99', stroke: t.action, width: 2 },
          ],
        })}
        getData={latencyData}
        readout={latencyReadout}
      />
      <Chart
        title="Throughput"
        legend={LAYERS.map((l) => ({
          label: l.label,
          color: `color-mix(in oklab, var(--${l.color}) ${l.a * 100}%, transparent)`,
          hatch: l.hatch,
        }))}
        build={(w, h, t) => ({
          ...base(w, h, t),
          series: [
            {},
            ...LAYERS.slice()
              .reverse()
              .map((l) => ({
                label: l.label,
                stroke: t[l.color],
                fill: l.hatch ? hatchFill(t[l.color], l.a, t.raised) : alpha(t[l.color], l.a),
                width: 1,
                points: { show: false },
              })),
          ],
        })}
        getData={throughputData}
      />
      <Chart
        title={selected ? `Node: ${selected}` : 'Node'}
        empty={selected ? undefined : 'Select a node to chart its utilization and queue.'}
        legend={[
          { label: 'util %', color: 'var(--ink)' },
          { label: 'queue', color: 'var(--action)' },
        ]}
        build={(w, h, t) => ({
          ...base(w, h, t),
          scales: { x: { time: false }, y: { range: [0, 100] }, q: {} },
          axes: [
            xAxis(t),
            { ...axis(t), size: 44 },
            { ...axis(t), scale: 'q', side: 1, size: 48, grid: { show: false } },
          ],
          series: [
            {},
            { label: 'util', stroke: t.ink, width: 1.5 },
            { label: 'queue', stroke: t.action, width: 1.5, scale: 'q' },
          ],
        })}
        getData={nodeData}
      />
    </div>
  );
}
