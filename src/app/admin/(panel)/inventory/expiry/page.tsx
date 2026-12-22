import Link from "next/link";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { requireStaff } from "@/lib/auth/auth";
import { pageGuard } from "../../guard";
import { BUCKET_LABEL, CLEARANCE_PREFIX, EXPIRY_WINDOWS, daysLeft, expiryBucket, suggestedClearancePct, type ExpiryBucket } from "@/lib/catalog/expiryRules";
import { ClearanceForm } from "./ClearanceForm";

export const metadata = { title: "Expiry report" };

const TONE: Record<ExpiryBucket, string> = { EXPIRED: "bg-red-100 text-red-800", D30: "bg-orange-100 text-orange-800", D60: "bg-amber-100 text-amber-800", D90: "bg-grain-100 text-grain-700", LATER: "bg-line text-ink" };

/**
 * Expiry report (QA-109) and near-expiry clearance (QA-096): every batch with stock that expires within the
 * window, with value at cost and selling price, and a one-click clearance offer per batch.
 */
export default async function ExpiryReport({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  await pageGuard("inventory");
  const canOffer = !!(await requireStaff("coupons"));
  const sp = await searchParams;
  const days = EXPIRY_WINDOWS.find((d) => String(d) === sp.days) ?? 90;
  const now = new Date();
  const batches = await db.batch.findMany({
    where: { qtyOnHand: { gt: 0 }, recalledAt: null, expiryDate: { lte: new Date(now.getTime() + days * 86400000) } },
    include: { variant: { include: { product: { select: { name: true } } } }, warehouse: { select: { code: true } } },
    orderBy: { expiryDate: "asc" },
  });
  const clearances = await db.offer.findMany({
    where: { isActive: true, appliesTo: "VARIANT", name: { startsWith: CLEARANCE_PREFIX }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
    select: { id: true, targetIds: true, value: true, endsAt: true, usedCount: true },
  });
  const clearanceFor = new Map(clearances.map((o) => [o.targetIds, o]));
  const rows = batches.map((b) => {
    const d = daysLeft(b.expiryDate, now);
    return { b, d, bucket: expiryBucket(d), cost: b.costPaise ?? b.variant.costPaise ?? null };
  });
  const totals = (["EXPIRED", "D30", "D60", "D90", ...(days > 90 ? ["LATER"] : [])] as ExpiryBucket[]).map((k) => {
    const rs = rows.filter((r) => r.bucket === k);
    return { k, units: rs.reduce((s, r) => s + r.b.qtyOnHand, 0), value: rs.reduce((s, r) => s + r.b.qtyOnHand * r.b.variant.pricePaise, 0), cost: rs.reduce((s, r) => s + r.b.qtyOnHand * (r.cost ?? 0), 0) };
  });

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/admin/inventory" className="text-sm text-ink-soft hover:underline">← Inventory</Link>
          <h1 className="page-title">Expiry report</h1>
          <p className="text-sm text-ink-soft">Batches with stock that expire within {days} days. Orders always take the batch that expires first; expired and recalled batches are never sold.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {EXPIRY_WINDOWS.map((w) => <Link key={w} href={`/admin/inventory/expiry?days=${w}`} className={`pill ${w === days ? "bg-ink text-white" : "bg-line text-ink"}`}>{w} days</Link>)}
          <a href={`/api/admin/reports/expiry?days=${days}`} className="btn-ghost" download>Download CSV</a>
        </div>
      </div>

      <div className={`grid gap-3 sm:grid-cols-2 ${days > 90 ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
        {totals.map((t) => (
          <div key={t.k} className="card p-4">
            <p className={`pill ${TONE[t.k]}`}>{BUCKET_LABEL[t.k]}</p>
            <p className="tnum mt-2 text-xl font-bold">{t.units} units</p>
            <p className="tnum text-xs text-ink-soft">{rupees(t.value)} at selling price{t.cost ? ` · ${rupees(t.cost)} at cost` : ""}</p>
          </div>
        ))}
      </div>

      <section className="card overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
            <tr><th className="px-4 py-2">Product</th><th>Batch</th><th>Expiry</th><th className="text-right">Units</th><th className="text-right">Value</th><th className="px-4">Clearance</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map(({ b, d, bucket }) => {
              const running = clearanceFor.get(b.variantId);
              return (
                <tr key={b.id} className="align-top">
                  <td className="px-4 py-2.5"><b>{b.variant.product.name}</b><span className="block text-xs text-ink-soft">{b.variant.label} · {b.variant.sku}</span></td>
                  <td><Link href={`/admin/inventory/${b.id}`} className="font-mono text-leaf-700 hover:underline">{b.batchNo}</Link><span className="block text-xs text-ink-faint">{b.warehouse.code}</span></td>
                  <td><span className={`pill ${TONE[bucket]}`}>{d < 0 ? `Expired ${-d} d ago` : d === 0 ? "Today" : `${d} days`}</span><span className="block text-xs text-ink-soft">{b.expiryDate.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</span></td>
                  <td className="tnum text-right">{b.qtyOnHand}</td>
                  <td className="tnum text-right">{rupees(b.qtyOnHand * b.variant.pricePaise)}</td>
                  <td className="px-4 py-2.5">
                    {bucket === "EXPIRED" ? (
                      <Link href={`/admin/inventory/${b.id}`} className="text-xs font-semibold text-red-700 hover:underline">Write off (can&apos;t be sold)</Link>
                    ) : running ? (
                      <Link href={`/admin/offers/${running.id}`} className="text-xs font-semibold text-leaf-700 hover:underline">{running.value}% off running{running.endsAt ? ` until ${running.endsAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}` : ""} · {running.usedCount} sold</Link>
                    ) : canOffer ? (
                      <ClearanceForm batchId={b.id} suggested={suggestedClearancePct(d)} />
                    ) : (
                      <span className="text-xs text-ink-faint">Needs Offers access</span>
                    )}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-ink-soft">Nothing expires in the next {days} days.</td></tr>}
          </tbody>
        </table>
      </section>
      <p className="text-xs text-ink-soft">Start clearance makes a % off offer on that pack size which ends a few days before the batch expires (or before your minimum shelf life at dispatch). Customers see the best-before date in the offer.</p>
    </div>
  );
}
