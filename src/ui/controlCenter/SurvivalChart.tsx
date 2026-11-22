import { useState, type MouseEvent } from 'react';
import { survivalAt } from '../../agents/performance/stats';
import { formatTime } from '../format';

const W = 640, H = 220, L = 44, R = 12, T = 12, B = 30;
/** Validated against the panel surface (dataviz validator, dark mode): lightness band, chroma, contrast pass. */
const LINE = '#6aa81c';

/**
 * Empirical survival curve S(t): share of subjects whose eyes were still open at time t.
 * Single series, so no legend box; the panel title names it. Hover shows the exact value.
 */
export function SurvivalChart({ curve, runs }: { curve: { t: number; p: number }[]; runs: number }) {
  const [hover, setHover] = useState<number | null>(null);
  if (curve.length < 2) return <p className="muted">The curve appears after the first stored result.</p>;

  const maxT = Math.max(10_000, Math.ceil((curve[curve.length - 1]!.t * 1.08) / 10_000) * 10_000);
  const x = (t: number) => L + (t / maxT) * (W - L - R);
  const y = (p: number) => T + (1 - p) * (H - T - B);

  let d = `M${x(0)},${y(1)}`;
  for (let i = 1; i < curve.length; i++) d += ` H${x(curve[i]!.t)} V${y(curve[i]!.p)}`;
  d += ` H${x(maxT)}`;
  const area = `${d} V${y(0)} H${x(0)} Z`;

  const xTicks: number[] = [];
  const step = maxT <= 60_000 ? 10_000 : maxT <= 180_000 ? 30_000 : 60_000;
  for (let t = 0; t <= maxT; t += step) xTicks.push(t);

  const onMove = (e: MouseEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * (W - L - R);
    setHover(Math.max(0, Math.min(maxT, (px / (W - L - R)) * maxT)));
  };
  const hp = hover === null ? null : survivalAt(curve, hover);

  return (
    <figure className="sc">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Survival curve from ${runs} stored runs`}>
        {[0, 0.25, 0.5, 0.75, 1].map((p) => (
          <g key={p}>
            <line x1={L} x2={W - R} y1={y(p)} y2={y(p)} className="sc-grid" />
            <text x={L - 8} y={y(p) + 4} className="sc-axis" textAnchor="end">{Math.round(p * 100)}%</text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={t} x={x(t)} y={H - 10} className="sc-axis" textAnchor="middle">{Math.round(t / 1000)}s</text>
        ))}
        <path d={area} fill={LINE} opacity={0.12} />
        <path d={d} fill="none" stroke={LINE} strokeWidth={2} strokeLinejoin="round" />
        {hover !== null && hp !== null && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="sc-cross" />
            <circle cx={x(hover)} cy={y(hp)} r={4} fill={LINE} stroke="var(--canopy)" strokeWidth={2} />
          </g>
        )}
        <rect x={L} y={T} width={W - L - R} height={H - T - B} fill="transparent"
          onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
      </svg>
      {hover !== null && hp !== null && (
        <div className="sc-tip" style={{ left: `${(x(hover) / W) * 100}%` }}>
          <b>{Math.round(hp * 100)}%</b> still staring at {formatTime(hover)}
        </div>
      )}
      <details className="sc-table">
        <summary>Data table</summary>
        <table className="hp-table">
          <thead><tr><th>From</th><th>Still staring</th></tr></thead>
          <tbody>{curve.map((s) => <tr key={s.t}><td>{formatTime(s.t)}</td><td>{Math.round(s.p * 100)}%</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
}
