"use client";

import { useState } from "react";

type Point = { label: string; full: string; valuePaise: number; orders: number; prevPaise: number };

const W = 640;
const H = 250;
const PAD = { l: 14, r: 14, t: 34, b: 30 };
const BASE = H - PAD.b;

// Validated pair (dataviz validate_palette, light, card surface): back = earlier period, front = this period.
const BACK = { from: "#b5dd84", to: "#86c24a" };
const FRONT = { from: "#5fb84a", to: "#1f8f66" };
const INK = "rgb(31 51 24)";
const INK_SOFT = "rgb(93 111 85)";

const short = (paise: number) => {
  const r = paise / 100;
  if (r >= 100000) return `₹${(r / 100000).toFixed(r >= 1000000 ? 0 : 1)}L`;
  if (r >= 1000) return `₹${(r / 1000).toFixed(r >= 10000 ? 0 : 1)}k`;
  return `₹${Math.round(r)}`;
};
const full = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

/** Smooth curve through the points (monotone-ish Catmull-Rom → cubic Béziers), never dipping below the baseline. */
function smoothPath(pts: [number, number][]) {
  if (pts.length < 2) return "";
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, Math.min(BASE, p1[1] + (p2[1] - p0[1]) / 6)];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, Math.min(BASE, p2[1] - (p3[1] - p1[1]) / 6)];
    d += ` C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p2[0]},${p2[1]}`;
  }
  return d;
}

/**
 * Layered area chart of daily sales: this period in front (green → teal), the period before behind it
 * (soft lime), on one ₹ scale. The best days carry thin callout lines with their amount and date;
 * hover or focus any day for both values.
 */
export function SalesChart({ points, periodLabel = "This period", prevLabel = "Period before" }: { points: Point[]; periodLabel?: string; prevLabel?: string }) {
  const max = Math.max(1, ...points.map((p) => Math.max(p.valuePaise, p.prevPaise)));
  const top = max * 1.12; // headroom for the callout labels
  const x = (i: number) => PAD.l + (i * (W - PAD.l - PAD.r)) / Math.max(1, points.length - 1);
  const y = (v: number) => PAD.t + 22 + (1 - v / top) * (BASE - PAD.t - 22);
  const toArea = (vals: number[]) => {
    const line = smoothPath(vals.map((v, i) => [x(i), y(v)]));
    return { line, area: line ? `${line} L${x(vals.length - 1)},${BASE} L${x(0)},${BASE} Z` : "" };
  };
  const front = toArea(points.map((p) => p.valuePaise));
  const back = toArea(points.map((p) => p.prevPaise));
  const hasPrev = points.some((p) => p.prevPaise > 0);

  // Callouts: up to three best days of this period, skipping any that would crowd a taller neighbour.
  const minGap = 74;
  const callouts: number[] = [];
  [...points.keys()]
    .filter((i) => points[i].valuePaise > 0)
    .sort((a, b) => points[b].valuePaise - points[a].valuePaise)
    .forEach((i) => { if (callouts.length < 3 && callouts.every((j) => Math.abs(x(i) - x(j)) >= minGap)) callouts.push(i); });

  const [hover, setHover] = useState<number | null>(null);
  const labelEvery = points.length > 10 ? Math.ceil(points.length / 7) : 1;
  const total = points.reduce((s, p) => s + p.valuePaise, 0);
  const prevTotal = points.reduce((s, p) => s + p.prevPaise, 0);
  const best = callouts[0];

  return (
    <figure className="grid gap-3">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full overflow-visible"
        role="img"
        aria-label={`Daily sales. ${periodLabel}: ${full(total)}. ${prevLabel}: ${full(prevTotal)}.${best !== undefined ? ` Best day ${points[best].full}: ${full(points[best].valuePaise)}.` : ""}`}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id="sc-back" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor={BACK.from} />
            <stop offset="1" stopColor={BACK.to} />
          </linearGradient>
          <linearGradient id="sc-front" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor={FRONT.from} />
            <stop offset="1" stopColor={FRONT.to} />
          </linearGradient>
        </defs>

        {/* Back layer: the period before. */}
        {hasPrev && back.area && <path d={back.area} fill="url(#sc-back)" opacity=".75" />}
        {/* Front layer: this period, with a 2px surface edge so it separates from the layer behind. */}
        {front.area && <path d={front.area} fill="url(#sc-front)" opacity=".92" />}
        {front.line && <path d={front.line} fill="none" stroke="#fffdf9" strokeWidth="2" opacity=".9" />}
        <line x1={PAD.l} x2={W - PAD.r} y1={BASE} y2={BASE} stroke="rgb(214 226 205)" />

        {/* Callouts: thin line up from the day's point, amount to the right, date rotated beside it. */}
        {hover === null && callouts.map((i, k) => {
          const cx = x(i);
          const cy = y(points[i].valuePaise);
          const tipY = PAD.t - 18 + k * 18;
          const right = cx < W - 70;
          return (
            <g key={i} pointerEvents="none">
              <line x1={cx} x2={cx} y1={tipY} y2={cy} stroke={FRONT.to} strokeWidth="1" opacity=".7" />
              <circle cx={cx} cy={cy} r="4" fill="#fffdf9" stroke={FRONT.to} strokeWidth="2" />
              <text x={right ? cx + 6 : cx - 6} y={tipY + 10} textAnchor={right ? "start" : "end"} fontSize="13" fontWeight="800" fill={INK}>{short(points[i].valuePaise)}</text>
              <text transform={`translate(${right ? cx - 4 : cx + 11} ${tipY + 2}) rotate(-90)`} textAnchor="end" fontSize="8.5" fill={INK_SOFT}>{points[i].label}</text>
            </g>
          );
        })}

        {points.map((p, i) => (i % labelEvery === 0 || i === points.length - 1) && (
          <text key={p.full} x={x(i)} y={H - 8} textAnchor={i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"} fontSize="11" fill={INK_SOFT}>{p.label}</text>
        ))}

        {/* Hover: crosshair and both values. */}
        {hover !== null && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={BASE} stroke={INK} strokeWidth="1" strokeDasharray="3 4" opacity=".35" />
            <circle cx={x(hover)} cy={y(points[hover].valuePaise)} r="5" fill="#fffdf9" stroke={FRONT.to} strokeWidth="2.5" />
            {(() => {
              const p = points[hover];
              const bw = 150;
              const tx = Math.min(W - PAD.r - bw, Math.max(PAD.l, x(hover) - bw / 2));
              const ty = Math.max(0, y(p.valuePaise) - 80);
              return (
                <g>
                  <rect x={tx} y={ty} width={bw} height="66" rx="12" fill="#fffdf9" stroke="rgb(226 234 219)" />
                  <text x={tx + 12} y={ty + 18} fontSize="11" fill={INK_SOFT}>{p.full}</text>
                  <rect x={tx + 12} y={ty + 27} width="8" height="8" rx="2" fill={FRONT.to} />
                  <text x={tx + 26} y={ty + 35} fontSize="12" fontWeight="800" fill={INK}>{full(p.valuePaise)} · {p.orders} order{p.orders === 1 ? "" : "s"}</text>
                  <rect x={tx + 12} y={ty + 44} width="8" height="8" rx="2" fill={BACK.to} />
                  <text x={tx + 26} y={ty + 52} fontSize="12" fill={INK_SOFT}>{full(p.prevPaise)} {prevLabel.toLowerCase()}</text>
                </g>
              );
            })()}
          </g>
        )}

        {/* Wide invisible hit areas, one per day. */}
        {points.map((p, i) => (
          <rect key={`hit-${p.full}`} x={x(i) - (W - PAD.l - PAD.r) / Math.max(1, points.length - 1) / 2} y={PAD.t} width={(W - PAD.l - PAD.r) / Math.max(1, points.length - 1)} height={BASE - PAD.t} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
      </svg>

      {/* Legend (two series), text in ink, colour only on the swatch. */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs font-semibold text-[#5d6f55]">
        <span className="inline-flex items-center gap-2"><span className="h-2.5 w-5 rounded-full" style={{ background: `linear-gradient(90deg, ${FRONT.from}, ${FRONT.to})` }} aria-hidden />{periodLabel} · {full(total)}</span>
        <span className="inline-flex items-center gap-2"><span className="h-2.5 w-5 rounded-full" style={{ background: `linear-gradient(90deg, ${BACK.from}, ${BACK.to})` }} aria-hidden />{prevLabel} · {full(prevTotal)}</span>
      </div>

      <figcaption className="sr-only">
        <table>
          <thead><tr><th>Day</th><th>{periodLabel}</th><th>Orders</th><th>{prevLabel}</th></tr></thead>
          <tbody>{points.map((p) => <tr key={p.full}><td>{p.full}</td><td>{full(p.valuePaise)}</td><td>{p.orders}</td><td>{full(p.prevPaise)}</td></tr>)}</tbody>
        </table>
      </figcaption>
    </figure>
  );
}
