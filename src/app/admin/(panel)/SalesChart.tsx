"use client";

import { useState } from "react";

type Point = { label: string; full: string; valuePaise: number; orders: number };

const W = 640;
const H = 230;
const PAD = { l: 52, r: 16, t: 24, b: 30 };

const short = (paise: number) => {
  const r = paise / 100;
  if (r >= 100000) return `₹${(r / 100000).toFixed(r >= 1000000 ? 0 : 1)}L`;
  if (r >= 1000) return `₹${(r / 1000).toFixed(r >= 10000 ? 0 : 1)}k`;
  return `₹${Math.round(r)}`;
};
const full = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

/** Smooth curve through the points (Catmull-Rom turned into cubic Béziers). */
function smoothPath(pts: [number, number][]) {
  if (pts.length < 2) return "";
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0]},${Math.min(H - PAD.b, c1[1])} ${c2[0]},${Math.min(H - PAD.b, c2[1])} ${p2[0]},${p2[1]}`;
  }
  return d;
}

/** Lavender area chart of daily sales. Hover or focus a day to see its value; the best day is marked. */
export function SalesChart({ points }: { points: Point[] }) {
  const max = Math.max(1, ...points.map((p) => p.valuePaise));
  // Round the top of the scale up to a tidy number.
  const step = 10 ** Math.floor(Math.log10(max));
  const top = Math.ceil(max / step) * step;
  const x = (i: number) => PAD.l + (i * (W - PAD.l - PAD.r)) / Math.max(1, points.length - 1);
  const y = (v: number) => PAD.t + (1 - v / top) * (H - PAD.t - PAD.b);
  const xy = points.map((p, i) => [x(i), y(p.valuePaise)] as [number, number]);
  const line = smoothPath(xy);
  const area = line ? `${line} L${x(points.length - 1)},${H - PAD.b} L${x(0)},${H - PAD.b} Z` : "";
  const best = points.reduce((b, p, i) => (p.valuePaise > points[b].valuePaise ? i : b), 0);
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? (points[best]?.valuePaise ? best : null);
  const labelEvery = points.length > 10 ? Math.ceil(points.length / 7) : 1;
  const total = points.reduce((s, p) => s + p.valuePaise, 0);

  return (
    <figure className="grid gap-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Daily sales chart. Total ${full(total)}. Best day ${points[best]?.full}: ${full(points[best]?.valuePaise ?? 0)}.`} onMouseLeave={() => setHover(null)}>
        <defs>
          <linearGradient id="sales-col" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="rgb(120 190 80)" stopOpacity=".55" />
            <stop offset="1" stopColor="rgb(120 190 80)" stopOpacity=".12" />
          </linearGradient>
          <linearGradient id="sales-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="rgb(62 162 28)" stopOpacity=".28" />
            <stop offset="1" stopColor="rgb(62 162 28)" stopOpacity=".02" />
          </linearGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(top * f)} y2={y(top * f)} stroke="rgb(236 230 240)" />
            <text x={PAD.l - 10} y={y(top * f) + 4} textAnchor="end" fontSize="11" fill="rgb(146 140 163)">{short(top * f)}</text>
          </g>
        ))}
        {points.map((p, i) => (i % labelEvery === 0 || i === points.length - 1) && (
          <text key={p.full} x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="rgb(146 140 163)">{p.label}</text>
        ))}
        {shown !== null && points[shown].valuePaise > 0 && (
          <rect x={x(shown) - Math.min(36, (W - PAD.l - PAD.r) / points.length / 2.2)} y={y(points[shown].valuePaise)} width={Math.min(72, (W - PAD.l - PAD.r) / points.length / 1.1)} height={H - PAD.b - y(points[shown].valuePaise)} rx="8" fill="url(#sales-col)" />
        )}
        {area && <path d={area} fill="url(#sales-fill)" />}
        {line && <path d={line} fill="none" stroke="rgb(27 122 5)" strokeWidth="4" strokeLinecap="round" />}
        {shown !== null && (
          <line x1={x(shown)} x2={x(shown)} y1={y(points[shown].valuePaise)} y2={H - PAD.b} stroke="rgb(150 128 236)" strokeDasharray="4 4" opacity=".6" />
        )}
        {xy.map(([cx, cy], i) => (
          <g key={i}>
            {/* Wide invisible hit area so each day is easy to point at. */}
            <rect x={cx - (W / points.length) / 2} y={PAD.t} width={W / points.length} height={H - PAD.t - PAD.b} fill="transparent" onMouseEnter={() => setHover(i)} />
            <circle cx={cx} cy={cy} r={shown === i ? 8 : points.length > 14 ? 0 : 6} fill="#fff" stroke="rgb(27 122 5)" strokeWidth="3" />
          </g>
        ))}
        {shown !== null && (() => {
          const tx = Math.min(W - PAD.r - 64, Math.max(PAD.l + 4, x(shown) - 46));
          const ty = Math.max(2, y(points[shown].valuePaise) - 58);
          return (
            <g pointerEvents="none">
              <rect x={tx} y={ty} width="92" height="48" rx="12" fill="#fffdf9" stroke="rgb(238 231 240)" filter="drop-shadow(0 6px 10px rgba(27,90,10,.18))" />
              <g stroke="#f2b31f" strokeWidth="3" strokeLinecap="round"><path d={`M${tx + 96} ${ty + 2}l6 -6`} /><path d={`M${tx + 100} ${ty + 12}l9 -1`} /><path d={`M${tx + 90} ${ty - 4}l1 -8`} /></g>
              <text x={tx + 46} y={ty + 21} textAnchor="middle" fontSize="17" fontWeight="800" fill="rgb(31 51 24)">{short(points[shown].valuePaise)}</text>
              <text x={tx + 46} y={ty + 38} textAnchor="middle" fontSize="12" fill="rgb(93 111 85)">{points[shown].orders} order{points[shown].orders === 1 ? "" : "s"}</text>
            </g>
          );
        })()}
      </svg>
      <figcaption className="sr-only">
        {points.map((p) => `${p.full}: ${full(p.valuePaise)}, ${p.orders} orders`).join("; ")}
      </figcaption>
    </figure>
  );
}
