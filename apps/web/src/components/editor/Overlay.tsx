// Live overlay: a canvas over the React Flow pane that animates sampled
// request/response hops. It runs its own rAF loop and reads the controller's
// non-reactive hop buffer; React never re-renders for it.
import { useReactFlow } from '@xyflow/react';
import { useEffect, useRef } from 'react';
import { useController } from '../../sim/context';
import { useRunStore } from '../../stores/runStore';
import { anchor } from './SimEdge';

/**
 * Theme variables for the dot colours in bucket order (request, response, response slower
 * than the latency objective, failure): dots of one colour are drawn as one path.
 */
const COLOR_VARS = ['--neutral', '--ok', '--warn', '--fail'] as const;
const FAIL_BUCKET = 3;

/** Reads the dot colours from the current theme into `out`. */
function readColors(out: string[]): void {
  const css = getComputedStyle(document.documentElement);
  COLOR_VARS.forEach((v, i) => {
    out[i] = css.getPropertyValue(v).trim() || '#808080';
  });
}
/** Dot radius in CSS px. */
const R = 2.5;
/**
 * Minimum on-screen travel time of a dot, in wall ms. Network hops last ~1 ms of sim
 * time, far less than one animation frame, so each dot travels over at least this long
 * (in sim time: this × the current speed). Send times and order stay exact.
 */
const MIN_TRAVEL_WALL_MS = 300;

export interface OverlayStats {
  fps: number;
  dots: number;
  /** Mean time (ms) the overlay's own drawing took per frame, over the last half second. */
  drawMs: number;
}

declare global {
  interface Window {
    /** Dev-only overlay counters, read by the FPS meter and manual perf checks. */
    __brownoutOverlay?: OverlayStats;
  }
}

export function Overlay() {
  const ctrl = useController();
  const rf = useReactFlow();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fpsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d');
    if (!ctx) return; // no 2D canvas (a test DOM): draw nothing
    let raf = 0;
    let w = 0;
    let h = 0;
    let dpr = 1;
    const resize = () => {
      const box = canvas.parentElement!.getBoundingClientRect();
      dpr = window.devicePixelRatio || 1;
      w = box.width;
      h = box.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas.parentElement!);
    resize();

    // Root start times, for colouring responses slower than the latency threshold.
    const rootStart = new Map<number, number>();
    // Dot positions per colour bucket (x, y pairs), reused across frames.
    const buckets = COLOR_VARS.map(() => ({ xy: new Float32Array(2 * 4096), n: 0 }));
    // Colours follow the theme: re-read when the root element's class changes.
    const colors: string[] = [];
    readColors(colors);
    const themeWatch = new MutationObserver(() => readColors(colors));
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    let frames = 0;
    let drawTotal = 0;
    let fpsT = performance.now();
    const stats: OverlayStats = { fps: 0, dots: 0, drawMs: 0 };
    if (import.meta.env.DEV) window.__brownoutOverlay = stats;

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const now = performance.now();
      frames++;
      if (now - fpsT >= 500) {
        stats.fps = (frames * 1000) / (now - fpsT);
        stats.drawMs = drawTotal / frames;
        frames = 0;
        drawTotal = 0;
        fpsT = now;
        if (fpsRef.current)
          fpsRef.current.textContent = `${stats.fps.toFixed(0)} fps · ${stats.dots} dots · ${stats.drawMs.toFixed(1)} ms`;
      }
      paint(now);
      drawTotal += performance.now() - now;
    };

    const paint = (now: number) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const run = useRunStore.getState();
      const doc = ctrl.run;
      if (doc === null || run.viewTime !== null || run.status === 'idle') {
        stats.dots = 0;
        return;
      }
      const t = ctrl.displayTime(now);
      const rate =
        run.speed === 'max' || run.lagging ? Math.max(0.25, run.effectiveSpeed) : run.speed;
      const minTravel = MIN_TRAVEL_WALL_MS * rate;
      const slo = doc.scenario.slos?.p99Ms ?? 500;
      const { x: vx, y: vy, zoom } = rf.getViewport();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Anchor positions per edge, computed once per frame.
      const edges = doc.design.edges;
      const ends: ({ ax: number; ay: number; bx: number; by: number } | null)[] = edges.map((e) => {
        const s = rf.getInternalNode(e.source);
        const d = rf.getInternalNode(e.target);
        if (!s || !d) return null;
        const a = anchor(s, 'out');
        const b = anchor(d, 'in');
        return {
          ax: a.x * zoom + vx,
          ay: a.y * zoom + vy,
          bx: b.x * zoom + vx,
          by: b.y * zoom + vy,
        };
      });

      const hops = ctrl.hops;
      let keep = 0;
      let dots = 0;
      for (let i = 0; i < hops.length; i++) {
        const hop = hops[i]!;
        const travel = Math.max(hop.arriveT - hop.sendT, minTravel);
        if (hop.sendT + travel < t) continue; // finished: drop
        hops[keep++] = hop;
        if (hop.dir === 0 && !rootStart.has(hop.rootId)) rootStart.set(hop.rootId, hop.sendT);
        if (hop.sendT > t) continue; // not sent yet
        const e = ends[hop.edgeIndex];
        if (!e) continue;
        const f = (t - hop.sendT) / travel;
        let px: number;
        let py: number;
        if (hop.dir === 0) {
          px = e.ax + (e.bx - e.ax) * f;
          py = e.ay + (e.by - e.ay) * f;
        } else {
          px = e.bx + (e.ax - e.bx) * f;
          py = e.by + (e.ay - e.by) * f;
        }
        if (px < -5 || py < -5 || px > w + 5 || py > h + 5) continue;
        let bucket: number;
        if (hop.status !== 'OK' && (hop.dir === 1 || hop.status === 'TIMEOUT')) bucket = 3;
        else if (hop.dir === 0) bucket = 0;
        else {
          const start = rootStart.get(hop.rootId);
          bucket = start !== undefined && hop.arriveT - start > slo ? 2 : 1;
        }
        dots++;
        if (hop.status === 'TIMEOUT' && f > 0.8) {
          // Fading timeouts are few: drawn one by one with their own alpha.
          ctx.globalAlpha = Math.max(0, (1 - f) / 0.2);
          ctx.fillStyle = colors[FAIL_BUCKET]!;
          ctx.beginPath();
          ctx.arc(px, py, R, 0, Math.PI * 2);
          ctx.fill();
          continue;
        }
        const b = buckets[bucket]!;
        if (b.n * 2 + 2 > b.xy.length) {
          const grown = new Float32Array(b.xy.length * 2);
          grown.set(b.xy);
          b.xy = grown;
        }
        b.xy[b.n * 2] = px;
        b.xy[b.n * 2 + 1] = py;
        b.n++;
      }
      ctx.globalAlpha = 1;
      // One path and one fill per colour instead of one per dot.
      for (let k = 0; k < buckets.length; k++) {
        const b = buckets[k]!;
        if (b.n === 0) continue;
        ctx.fillStyle = colors[k]!;
        ctx.beginPath();
        for (let j = 0; j < b.n; j++) {
          const x = b.xy[j * 2]!;
          const y = b.xy[j * 2 + 1]!;
          ctx.moveTo(x + R, y);
          ctx.arc(x, y, R, 0, Math.PI * 2);
        }
        ctx.fill();
        b.n = 0;
      }
      hops.length = keep;
      stats.dots = dots;
      if (rootStart.size > 20_000) {
        const live = new Set(hops.map((x) => x.rootId));
        for (const k of rootStart.keys()) if (!live.has(k)) rootStart.delete(k);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      themeWatch.disconnect();
    };
  }, [ctrl, rf]);

  return (
    <>
      <canvas ref={canvasRef} aria-hidden className="pointer-events-none absolute inset-0 z-10" />
      {import.meta.env.DEV && (
        <div
          ref={fpsRef}
          className="pointer-events-none absolute top-2 right-2 z-10 rounded-sm bg-raised/90 px-1.5 py-0.5 text-xs text-muted tabular-nums"
        />
      )}
    </>
  );
}
