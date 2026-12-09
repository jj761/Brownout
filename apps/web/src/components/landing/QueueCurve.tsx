// The hockey stick, drawn from the M/M/1 formula rather than from data: with a 50 ms service
// time, the mean time in system is W = S / (1 − ρ). Styled as the editor's charts, drawn at
// the box's own pixel size so its 13px labels stay 13px at every width.
import { useEffect, useRef, useState } from 'react';

const S = 50; // service time, ms
const PAD = { l: 64, r: 20, t: 20, b: 44 };
const Y_MAX = 1000;
const MARKS = [0.5, 0.8, 0.9, 0.95];
const wait = (rho: number) => S / (1 - rho);

export function QueueCurve() {
  const box = useRef<HTMLDivElement>(null);
  const [{ W, H }, setSize] = useState({ W: 560, H: 340 });
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => {
      if (!e) return;
      const W = Math.max(240, Math.round(e.contentRect.width));
      const H = Math.max(200, Math.round(e.contentRect.height));
      setSize((s) => (s.W === W && s.H === H ? s : { W, H }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const x = (rho: number) => PAD.l + rho * (W - PAD.l - PAD.r);
  const y = (ms: number) => H - PAD.b - (Math.min(ms, Y_MAX) / Y_MAX) * (H - PAD.t - PAD.b);
  const pts: string[] = [];
  for (let i = 0; i <= 200; i++) {
    const rho = (i / 200) * 0.955;
    pts.push(`${x(rho).toFixed(1)},${y(wait(rho)).toFixed(1)}`);
  }
  return (
    <div className="flex h-full flex-col rounded-lg border border-line bg-raised p-5" data-ui>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-sm font-medium">Mean time in system, one worker</p>
        <p className="text-xs text-muted">M/M/1, 50 ms per request</p>
      </div>
      <div ref={box} className="relative mt-3 min-h-0 flex-1">
        <svg
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          className="absolute inset-0"
          role="img"
          aria-label="Latency against utilization: 100 ms at 50%, 250 ms at 80%, 500 ms at 90%, 1 s at 95%"
        >
          {[0, 250, 500, 750, 1000].map((v) => (
            <g key={v}>
              <line
                x1={PAD.l}
                x2={W - PAD.r}
                y1={y(v)}
                y2={y(v)}
                stroke="var(--ink)"
                strokeOpacity="0.08"
              />
              <text
                x={PAD.l - 10}
                y={y(v) + 4.5}
                textAnchor="end"
                fontSize="13"
                fill="var(--muted)"
              >
                {v === 1000 ? '1 s' : `${v} ms`}
              </text>
            </g>
          ))}
          {[0, 0.25, 0.5, 0.75, 1].map((v) => (
            <text
              key={v}
              x={x(v)}
              y={H - PAD.b + 24}
              textAnchor={v === 0 ? 'start' : v === 1 ? 'end' : 'middle'}
              fontSize="13"
              fill="var(--muted)"
            >
              {v * 100}%
            </text>
          ))}
          <text x={W - PAD.r} y={H - 4} textAnchor="end" fontSize="13" fill="var(--muted)">
            utilization
          </text>
          <polygon
            points={`${x(0)},${y(0)} ${pts.join(' ')} ${x(0.955)},${y(0)}`}
            fill="var(--action)"
            fillOpacity="0.08"
          />
          <polyline
            points={pts.join(' ')}
            fill="none"
            stroke="var(--action)"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          {MARKS.map((rho) => {
            const ms = wait(rho);
            return (
              <g key={rho}>
                <circle
                  cx={x(rho)}
                  cy={y(ms)}
                  r="4.5"
                  fill="var(--raised)"
                  stroke="var(--ink)"
                  strokeWidth="1.5"
                />
                <text
                  x={x(rho) - 10}
                  y={y(ms) - 2}
                  textAnchor="end"
                  fontSize="13"
                  fontWeight="500"
                  fill="var(--ink)"
                >
                  {ms >= 999 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms)} ms`}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
