import Link from "next/link";
import { PRESETS } from "@/lib/finance/reports";

/** Shared bits for the Payments and Profit pages (server components). */

export const fmtDay = (d: string) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
export const fmtDate = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
export const ageText = (days: number) => (days === 0 ? "today" : days === 1 ? "1 day" : `${days} days`);

export function Tabs({ active }: { active: "payments" | "profit" }) {
  const tab = (on: boolean) => `rounded-lg px-3 py-1.5 text-sm ${on ? "bg-leaf-700 font-semibold text-white" : "text-ink-soft hover:bg-leaf-50"}`;
  return (
    <nav aria-label="Payments sections" className="flex gap-1">
      <Link href="/admin/payments" className={tab(active === "payments")} aria-current={active === "payments" ? "page" : undefined}>Reconciliation</Link>
      <Link href="/admin/payments/profit" className={tab(active === "profit")} aria-current={active === "profit" ? "page" : undefined}>Profit</Link>
    </nav>
  );
}

export function PeriodFilter({ base, from, to, preset }: { base: string; from: string; to: string; preset?: string }) {
  const chip = (on: boolean) => `pill border px-3 py-1 ${on ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white hover:border-leaf-500"}`;
  return (
    <div className="card grid gap-3 p-4">
      <div className="flex flex-wrap gap-2">
        {PRESETS.map((p) => <Link key={p.key} href={`${base}?preset=${p.key}`} className={chip(preset === p.key)}>{p.label}</Link>)}
      </div>
      <form className="flex flex-wrap items-end gap-3">
        <div><label htmlFor="from" className="label">From</label><input id="from" name="from" type="date" defaultValue={from} className="input py-1.5" /></div>
        <div><label htmlFor="to" className="label">To</label><input id="to" name="to" type="date" defaultValue={to} className="input py-1.5" /></div>
        <button className="btn-primary py-2">Apply</button>
      </form>
    </div>
  );
}

export function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: React.ReactNode; tone?: "warn" | "bad" }) {
  return (
    <div className={`card grid gap-1 p-5 ${tone === "bad" ? "border-red-200" : tone === "warn" ? "border-grain-300" : ""}`}>
      <span className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{label}</span>
      <span className="tnum text-2xl font-bold">{value}</span>
      {sub && <span className="text-xs text-ink-faint">{sub}</span>}
    </div>
  );
}

const PILL: Record<string, { cls: string; label: string }> = {
  MATCHED: { cls: "bg-leaf-50 text-leaf-800", label: "Matched" },
  MISMATCH: { cls: "bg-red-50 text-red-700", label: "Mismatch" },
  PENDING: { cls: "bg-grain-100 text-grain-700", label: "Needs line items" },
};
export function StatusPill({ status }: { status: string }) {
  const p = PILL[status] ?? { cls: "bg-leaf-50 text-ink-soft", label: status };
  return <span className={`pill ${p.cls}`}>{p.label}</span>;
}

export const GATEWAY_LABEL: Record<string, string> = { RAZORPAY: "Razorpay", CASHFREE: "Cashfree", TEST: "Test gateway", COD: "COD remittance" };
