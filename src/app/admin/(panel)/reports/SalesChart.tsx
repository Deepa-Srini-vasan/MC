"use client";

import { useMemo, useState } from "react";

type Bucket = { start: string; end: string; sales: number; orders: number };

const rupeesShort = (paise: number) => {
  const r = paise / 100;
  if (r >= 1e7) return `₹${(r / 1e7).toFixed(r >= 1e8 ? 0 : 1)}Cr`;
  if (r >= 1e5) return `₹${(r / 1e5).toFixed(r >= 1e6 ? 0 : 1)}L`;
  if (r >= 1e3) return `₹${(r / 1e3).toFixed(r >= 1e4 ? 0 : 1)}k`;
  return `₹${Math.round(r)}`;
};
const fullRupees = (p: number) => "₹" + (p / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 });
const label = (d: string) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

/** "Nice" axis maximum and step so gridlines land on round numbers. */
function niceScale(max: number) {
  if (max <= 0) return { top: 100_00, step: 25_00 };
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  return { top: Math.ceil(max / step) * step, step };
}

/** Single-series bar chart of sales per day (or per week for long ranges), with hover details and a table view. */
export function SalesChart({ buckets, weekly }: { buckets: Bucket[]; weekly: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const W = 760, H = 260, L = 56, R = 12, T = 12, B = 30;
  const plotW = W - L - R, plotH = H - T - B;
  const { top, step } = useMemo(() => niceScale(Math.max(...buckets.map((b) => b.sales), 0)), [buckets]);
  const n = buckets.length;
  const slot = plotW / Math.max(n, 1);
  const barW = Math.max(2, Math.min(28, slot - 2)); // 2px gap between bars
  const y = (v: number) => T + plotH - (v / top) * plotH;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const labelEvery = Math.ceil(n / 8);
  const total = buckets.reduce((s, b) => s + b.sales, 0);

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-bold">Sales {weekly ? "per week" : "per day"}</h2>
        <button type="button" onClick={() => setAsTable((t) => !t)} className="text-sm text-leaf-700 underline">{asTable ? "Show chart" : "Show as table"}</button>
      </div>
      {total === 0 && !asTable ? (
        <p className="rounded-lg bg-leaf-50 px-4 py-8 text-center text-sm text-ink-soft">No sales in this period.</p>
      ) : asTable ? (
        <div className="max-h-80 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white text-left text-xs uppercase text-ink-soft"><tr><th className="py-2">{weekly ? "Week of" : "Date"}</th><th className="text-right">Orders</th><th className="text-right">Sales</th></tr></thead>
            <tbody className="tnum divide-y divide-line">
              {buckets.map((b) => <tr key={b.start}><td className="py-1.5">{label(b.start)}{weekly && ` – ${label(b.end)}`}</td><td className="text-right">{b.orders}</td><td className="text-right">{fullRupees(b.sales)}</td></tr>)}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative overflow-x-auto">
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[520px]" role="img" aria-label={`Bar chart of sales ${weekly ? "per week" : "per day"}. Use "Show as table" for exact figures.`} onMouseLeave={() => setHover(null)}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="rgb(var(--line))" strokeWidth={1} />
                <text x={L - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-ink-faint text-[11px] tnum">{rupeesShort(t)}</text>
              </g>
            ))}
            {buckets.map((b, i) => {
              const x = L + i * slot + (slot - barW) / 2;
              const h = Math.max(b.sales > 0 ? 2 : 0, (b.sales / top) * plotH);
              const r = Math.min(4, barW / 2, h);
              return (
                <g key={b.start}>
                  {/* Rounded top, square base on the axis */}
                  {h > 0 && (
                    <path
                      d={`M${x},${T + plotH} V${T + plotH - h + r} Q${x},${T + plotH - h} ${x + r},${T + plotH - h} H${x + barW - r} Q${x + barW},${T + plotH - h} ${x + barW},${T + plotH - h + r} V${T + plotH} Z`}
                      fill={hover === i ? "rgb(var(--leaf-800))" : "rgb(var(--leaf-600))"}
                    />
                  )}
                  {/* Hit area larger than the bar */}
                  <rect x={L + i * slot} y={T} width={slot} height={plotH} fill="transparent" onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={0} aria-label={`${label(b.start)}: ${fullRupees(b.sales)}, ${b.orders} orders`} />
                  {i % labelEvery === 0 && (
                    <text x={L + i * slot + slot / 2} y={H - 10} textAnchor="middle" className="fill-ink-faint text-[11px]">{label(b.start)}</text>
                  )}
                </g>
              );
            })}
            <line x1={L} x2={W - R} y1={T + plotH} y2={T + plotH} stroke="rgb(var(--ink-faint))" strokeWidth={1} />
          </svg>
          {hover !== null && (
            <div
              className="pointer-events-none absolute top-1 rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-lg"
              style={{ left: `clamp(0px, calc(${((L + hover * slot + slot / 2) / W) * 100}% - 70px), calc(100% - 150px))` }}
            >
              <div className="font-semibold text-ink">{label(buckets[hover].start)}{weekly && ` – ${label(buckets[hover].end)}`}</div>
              <div className="tnum text-ink-soft">{fullRupees(buckets[hover].sales)} · {buckets[hover].orders} order{buckets[hover].orders === 1 ? "" : "s"}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
