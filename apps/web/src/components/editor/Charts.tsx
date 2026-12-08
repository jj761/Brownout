// Run charts: latency p50/p99 on a log axis, throughput stacked by
// outcome, and the selected node's utilization and queue. uPlot instances are created
// once and fed with setData at ~10 Hz from the non-reactive frame store.
import { useEffect, useRef } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { faultTag } from '../../editor/faults';
import { useController } from '../../sim/context';
import type { SimController } from '../../sim/SimController';
import { useEditorStore } from '../../stores/editorStore';
import { useRunStore } from '../../stores/runStore';
import { fmtMs } from '../ui/ui';

/** Sliding window shown while the run plays. */
const WINDOW_MS = 60_000;
const REFRESH_MS = 100;

const AXIS = {
  stroke: '#71717a',
  grid: { stroke: 'rgb(127 127 127 / 0.2)', width: 1 },
  ticks: { stroke: 'rgb(127 127 127 / 0.2)', width: 1 },
  font: '10px "JetBrains Mono", monospace',
};

type Build = (width: number, height: number) => uPlot.Options;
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
function markers(ctrl: SimController) {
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
    ctx.font = `${10 * devicePixelRatio}px "JetBrains Mono", monospace`;
    for (const m of marks) {
      const x = u.valToPos(m.t / 1000, 'x', true);
      if (x < u.bbox.left || x > u.bbox.left + u.bbox.width) continue;
      ctx.strokeStyle = 'rgba(239,68,68,0.7)';
      ctx.setLineDash([4 * devicePixelRatio, 3 * devicePixelRatio]);
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, top + height);
      ctx.stroke();
      ctx.fillStyle = 'rgba(248,113,113,0.9)';
      ctx.fillText(m.tag, x + 3 * devicePixelRatio, top + 11 * devicePixelRatio);
    }
    if (st.viewTime !== null) {
      const x = u.valToPos(st.viewTime / 1000, 'x', true);
      ctx.setLineDash([]);
      ctx.strokeStyle = '#f59e0b';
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
}: {
  title: string;
  legend: { label: string; color: string }[];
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
    const r = el.getBoundingClientRect();
    const opts = buildRef.current(Math.max(100, r.width), Math.max(60, r.height));
    opts.hooks = { ...opts.hooks, draw: [markers(ctrl)] };
    const empty: uPlot.AlignedData = opts.series.map(() => []) as unknown as uPlot.AlignedData;
    const u = new uPlot(opts, empty, el);
    const ro = new ResizeObserver(() => {
      const b = el.getBoundingClientRect();
      u.setSize({ width: Math.max(100, b.width), height: Math.max(60, b.height) });
    });
    ro.observe(el);
    let lastKey = '';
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
      u.destroy();
    };
  }, [ctrl]);

  return (
    <figure className="flex min-w-0 flex-1 flex-col rounded-lg border border-zinc-800 bg-zinc-900/40 p-2">
      <figcaption className="mb-1 flex items-center gap-3 text-xs">
        <span className="font-medium text-zinc-300">{title}</span>
        {legend.map((l) => (
          <span key={l.label} className="flex items-center gap-1 text-zinc-500">
            <span className="inline-block size-2 rounded-sm" style={{ background: l.color }} />
            {l.label}
          </span>
        ))}
        {readout && (
          <span
            ref={readoutEl}
            className="ml-auto font-mono text-zinc-300 tabular-nums"
            data-testid={`readout-${title}`}
          />
        )}
      </figcaption>
      <div ref={box} className="min-h-0 flex-1" data-testid={`chart-${title}`} />
    </figure>
  );
}

const base = (width: number, height: number): Omit<uPlot.Options, 'series'> => ({
  width,
  height,
  legend: { show: false },
  cursor: { drag: { x: false, y: false } },
  axes: [
    { ...AXIS, values: (_u, v) => v.map((x) => `${x}s`) },
    { ...AXIS, size: 48 },
  ],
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

const LAYERS = [
  { label: 'ok', color: '#22c55e', fields: ['rootsOk'] },
  { label: 'timeout', color: '#f59e0b', fields: ['timeouts'] },
  { label: 'rejected', color: '#fb923c', fields: ['rejected'] },
  { label: 'unavailable', color: '#ef4444', fields: ['unavailable'] },
  { label: 'other', color: '#a855f7', fields: ['errors', 'circuitOpen', 'rateLimited'] },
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
    <div className="flex h-full gap-2">
      <Chart
        title="Latency"
        legend={[
          { label: 'p50', color: '#38bdf8' },
          { label: 'p99', color: '#f59e0b' },
        ]}
        build={(w, h) => ({
          ...base(w, h),
          scales: { x: { time: false }, y: { distr: 3 } },
          axes: [
            base(w, h).axes![0]!,
            {
              ...AXIS,
              size: 52,
              values: (_u, v) => v.map(logLabel),
            },
          ],
          series: [
            {},
            { label: 'p50', stroke: '#38bdf8', width: 1.5, spanGaps: false },
            { label: 'p99', stroke: '#f59e0b', width: 1.5 },
          ],
        })}
        getData={latencyData}
        readout={latencyReadout}
      />
      <Chart
        title="Throughput"
        legend={LAYERS.map((l) => ({ label: l.label, color: l.color }))}
        build={(w, h) => ({
          ...base(w, h),
          series: [
            {},
            ...LAYERS.slice()
              .reverse()
              .map((l) => ({
                label: l.label,
                stroke: l.color,
                fill: `${l.color}cc`,
                width: 1,
                points: { show: false },
              })),
          ],
        })}
        getData={throughputData}
      />
      <Chart
        title={selected ? `Node: ${selected}` : 'Node (select one)'}
        legend={[
          { label: 'util %', color: '#22c55e' },
          { label: 'queue', color: '#38bdf8' },
        ]}
        build={(w, h) => ({
          ...base(w, h),
          scales: { x: { time: false }, y: { range: [0, 100] }, q: {} },
          axes: [
            base(w, h).axes![0]!,
            { ...AXIS, size: 40 },
            { ...AXIS, scale: 'q', side: 1, size: 44, grid: { show: false } },
          ],
          series: [
            {},
            { label: 'util', stroke: '#22c55e', width: 1.5 },
            { label: 'queue', stroke: '#38bdf8', width: 1.5, scale: 'q' },
          ],
        })}
        getData={nodeData}
      />
    </div>
  );
}
