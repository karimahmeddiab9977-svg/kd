// Lightweight SVG charts: thin marks, rounded data-ends on the baseline, recessive grid,
// hover/tap tooltip on every mark. Single series → no legend; values labeled in text tokens.
import { useId, useRef, useState } from 'react';
import { fmtNum } from '../lib/format';

interface Pt { label: string; value: number; tip?: string; dim?: boolean }

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

export function BarChart({ data, height = 140, showEvery = 1, format = (v: number) => fmtNum(v) }: { data: Pt[]; height?: number; showEvery?: number; format?: (v: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const W = 320, H = height, pb = 18, pt = 8, pl = 2;
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  const n = data.length || 1;
  const slot = (W - pl) / n;
  const bw = Math.max(2, Math.min(22, slot - 2));
  const y = (v: number) => pt + (H - pb - pt) * (1 - v / max);
  const ticks = [0, max / 2, max];
  return (
    <div className="chart-wrap" ref={ref} onMouseLeave={() => setHover(null)}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="bar chart">
        {ticks.map((t) => <line key={t} className="gridline" x1={0} x2={W} y1={y(t)} y2={y(t)} />)}
        {data.map((d, i) => {
          const x = pl + i * slot + (slot - bw) / 2;
          const top = y(d.value);
          const h = Math.max(0, H - pb - top);
          const r = Math.min(4, bw / 2, h);
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onTouchStart={() => setHover(i)} onClick={() => setHover(i)}>
              {h > 0 && <path className={`barm ${d.dim || (hover !== null && hover !== i) ? 'dim' : ''}`} d={`M${x},${H - pb} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${H - pb} Z`} />}
              <rect className="hit" x={pl + i * slot} y={0} width={slot} height={H} />
              {(i % showEvery === 0) && <text className="axis" x={x + bw / 2} y={H - 4} textAnchor="middle">{d.label}</text>}
            </g>
          );
        })}
        <text className="axis" x={W} y={y(max) - 1} textAnchor="end" dominantBaseline="text-after-edge">{format(max)}</text>
      </svg>
      {hover !== null && data[hover] && (
        <div className="tip" style={{ left: `${((pl + hover * slot + slot / 2) / W) * 100}%`, top: `${(y(data[hover].value) / H) * 100}%` }}>
          {data[hover].tip ?? data[hover].label} · {format(data[hover].value)}
        </div>
      )}
    </div>
  );
}

export function LineChart({ data, height = 140, format = (v: number) => fmtNum(v), zero = false }: { data: Pt[]; height?: number; format?: (v: number) => string; zero?: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const gid = 'lg' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const W = 320, H = height, pb = 18, pt = 10, px = 6;
  if (!data.length) return null;
  const vals = data.map((d) => d.value);
  let lo = zero ? 0 : Math.min(...vals), hi = Math.max(...vals);
  if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.12;
  lo = zero ? 0 : lo - pad; hi += pad;
  const x = (i: number) => px + (data.length === 1 ? (W - 2 * px) / 2 : (i * (W - 2 * px)) / (data.length - 1));
  const y = (v: number) => pt + (H - pb - pt) * (1 - (v - lo) / (hi - lo));
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(i)},${y(d.value)}`).join(' ');
  const area = `${line} L${x(data.length - 1)},${H - pb} L${x(0)},${H - pb} Z`;
  const step = Math.ceil(data.length / 6);
  return (
    <div className="chart-wrap" onMouseLeave={() => setHover(null)}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="line chart"
        onMouseMove={(e) => { const r = (e.currentTarget as SVGElement).getBoundingClientRect(); const i = Math.round(((e.clientX - r.left) / r.width * W - px) / ((W - 2 * px) / Math.max(1, data.length - 1))); setHover(Math.max(0, Math.min(data.length - 1, i))); }}
        onTouchStart={(e) => { const r = (e.currentTarget as SVGElement).getBoundingClientRect(); const i = Math.round(((e.touches[0].clientX - r.left) / r.width * W - px) / ((W - 2 * px) / Math.max(1, data.length - 1))); setHover(Math.max(0, Math.min(data.length - 1, i))); }}>
        {[lo + (hi - lo) * 0.25, lo + (hi - lo) * 0.75].map((t) => <line key={t} className="gridline" x1={0} x2={W} y1={y(t)} y2={y(t)} />)}
        <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--mark)" stopOpacity=".28" /><stop offset="1" stopColor="var(--mark)" stopOpacity="0" /></linearGradient></defs>
        <path d={area} fill={`url(#${gid})`} />
        <path className="linem" d={line} />
        {data.map((d, i) => (i % step === 0 || i === data.length - 1) && <text key={'l' + i} className="axis" x={x(i)} y={H - 4} textAnchor="middle">{d.label}</text>)}
        {hover !== null && <line className="gridline" x1={x(hover)} x2={x(hover)} y1={pt} y2={H - pb} />}
        {data.map((d, i) => (data.length <= 12 || hover === i || i === data.length - 1) && <circle key={i} className="dotm" cx={x(i)} cy={y(d.value)} r={hover === i ? 5 : 4} />)}
      </svg>
      {hover !== null && (
        <div className="tip" style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(data[hover].value) / H) * 100}%` }}>
          {data[hover].tip ?? data[hover].label} · {format(data[hover].value)}
        </div>
      )}
    </div>
  );
}

export function HBars({ rows, format }: { rows: { label: string; value: number; sub?: string; level?: 'ok' | 'near' | 'over' }[]; format: (v: number) => string }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <div className="hbar">
      {rows.map((r) => (
        <div key={r.label} className="hbar-row">
          <div className="top"><span>{r.label}</span><span className="num dim">{format(r.value)}{r.sub && <span className="muted"> {r.sub}</span>}</span></div>
          <div className={`bar ${r.level === 'near' ? 'warn' : r.level === 'over' ? 'bad' : ''}`}><i style={{ width: `${(r.value / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  );
}
