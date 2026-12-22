import Link from "next/link";
import { db } from "@/lib/core/db";
import { fmtDay, todayIst } from "@/lib/inventory/purchasing";
import { OPEN_RUN_STATUSES, RUN_PILL, RUN_STATUS_LABEL, loadPlan, type PlanLine } from "@/lib/inventory/production";
import { createProductionRun } from "../../productionActions";
import { ActionForm } from "../suppliers/ActionForm";
import { pageGuard } from "../guard";
import { Icon } from "../icons";
import { deleteProductionRun } from "../../deleteActions";
import { RowActions } from "../RowActions";

export const metadata = { title: "Production planning" };

const STATUS: Record<PlanLine["status"], { label: string; cls: string }> = {
  urgent: { label: "Urgent", cls: "bg-red-50 text-red-800" },
  low: { label: "Low", cls: "bg-grain-100 text-grain-700" },
  ok: { label: "OK", cls: "bg-leaf-100 text-leaf-800" },
  no_sales: { label: "No sales", cls: "bg-line text-ink-soft" },
};
const ORDER = { urgent: 0, low: 1, ok: 2, no_sales: 3 };
const n1 = (n: number) => (n >= 10 ? Math.round(n).toLocaleString("en-IN") : n.toFixed(1));

export default async function ProductionPlanning({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageGuard("inventory");
  const sp = await searchParams;
  const all = sp.show === "all";
  const [{ settings, lines }, runs] = await Promise.all([
    loadPlan(),
    db.productionRun.findMany({
      where: { OR: [{ status: { in: OPEN_RUN_STATUSES } }, { updatedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } }] },
      orderBy: [{ createdAt: "desc" }], take: 30,
      include: { items: { select: { plannedQty: true, producedQty: true } } },
    }),
  ]);
  const needs = lines.filter((l) => l.suggested > 0 || l.status === "urgent");
  const shown = (all ? lines : needs).slice().sort((a, b) => ORDER[a.status] - ORDER[b.status] || (a.coverDays ?? 1e9) - (b.coverDays ?? 1e9));
  const urgent = lines.filter((l) => l.status === "urgent").length;
  const atRisk = lines.reduce((t, l) => t + (l.status === "no_sales" ? 0 : l.atRisk), 0);
  const open = runs.filter((r) => OPEN_RUN_STATUSES.includes(r.status));
  const inRuns = lines.reduce((t, l) => t + l.planned, 0);

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="page-title">Production planning</h1>
          <p className="max-w-3xl text-sm text-ink-soft">
            How long each pack&rsquo;s stock will last at its recent sales, and how many to make next. Stock that would expire before it sells is left out.
            Based on the last {settings.salesDays} days of sales, {settings.leadDays} day{settings.leadDays === 1 ? "" : "s"} to make a batch, and aiming for {settings.coverDays} days of stock
            (<Link href="/admin/settings#productionSalesDays" className="text-leaf-700 underline">change</Link>).
          </p>
        </div>
        <nav aria-label="Inventory tools" className="flex flex-wrap gap-2">
          <Link href="/admin/inventory" className="btn-ghost">Inventory</Link>
          <Link href="/admin/purchase-orders" className="btn-ghost">Purchase orders</Link>
        </nav>
      </div>

      <dl className="tnum grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile icon="clock" label="Urgent packs" value={String(urgent)} sub={`less than ${settings.leadDays} days of stock`} warn={urgent > 0} />
        <Tile icon="list" label="Packs to make" value={String(needs.length)} sub={`of ${lines.length} active packs`} />
        <Tile icon="box" label="Open production runs" value={String(open.length)} sub={inRuns ? `${inRuns.toLocaleString("en-IN")} units still to make` : undefined} />
        <Tile icon="shield" label="Units at risk of expiring" value={atRisk.toLocaleString("en-IN")} sub="won't sell before expiry at current sales" warn={atRisk > 0} />
      </dl>

      <section className="grid gap-3" aria-labelledby="plan-h">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="plan-h" className="text-lg font-bold">What to make next</h2>
          <nav aria-label="Which packs" className="flex gap-2 text-sm">
            <Link href="/admin/production" className={`pill border px-3 py-1 ${!all ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white"}`} aria-current={!all ? "page" : undefined}>Needs making <span className="tnum ml-1 opacity-75">{needs.length}</span></Link>
            <Link href="/admin/production?show=all" className={`pill border px-3 py-1 ${all ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white"}`} aria-current={all ? "page" : undefined}>All packs <span className="tnum ml-1 opacity-75">{lines.length}</span></Link>
          </nav>
        </div>
        {shown.length === 0 ? (
          <p className="card p-6 text-center text-sm text-ink-soft">Nothing needs making right now: every selling pack has enough stock. <Link href="/admin/production?show=all" className="text-leaf-700 underline">See all packs</Link></p>
        ) : (
          <ActionForm action={createProductionRun} submitLabel="Plan production run" pendingLabel="Planning…" className="grid gap-3">
            <div className="card overflow-x-auto">
              <table className="w-full min-w-[940px] text-sm">
                <caption className="sr-only">Stock cover and suggested production for each pack</caption>
                <thead className="border-b border-line text-left text-xs uppercase">
                  <tr>
                    <th scope="col" className="px-4 py-3">Pack</th><th scope="col">Status</th>
                    <th scope="col" className="text-right">Sold / day</th><th scope="col" className="text-right">In stock</th>
                    <th scope="col" className="text-right">Days of stock</th><th scope="col" className="text-right">In runs</th>
                    <th scope="col" className="px-4 text-right">Make</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {shown.map((l) => (
                    <tr key={l.variantId} className="hover:bg-leaf-50">
                      <td className="px-4 py-2">
                        <Link href={`/admin/products/${l.productId}`} className="font-semibold hover:underline">{l.productName}</Link>
                        <span className="block text-xs text-ink-faint">{l.label} · {l.sku} · keeps {l.shelfLifeDays} days{l.casePack > 1 ? ` · cases of ${l.casePack}` : ""}</span>
                      </td>
                      <td><span className={`pill ${STATUS[l.status].cls}`}>{STATUS[l.status].label}</span></td>
                      <td className="tnum text-right">{l.ratePerDay ? n1(l.ratePerDay) : "–"}<span className="block text-xs text-ink-faint">{l.sold} in {settings.salesDays}d</span></td>
                      <td className="tnum text-right">
                        {l.onHand.toLocaleString("en-IN")}
                        {l.atRisk > 0 && l.status !== "no_sales" && <span className="block text-xs font-semibold text-red-700">{l.atRisk} may expire</span>}
                      </td>
                      <td className={`tnum text-right ${l.status === "urgent" ? "font-semibold text-red-700" : ""}`}>{l.coverDays === null ? "–" : Math.floor(l.coverDays)}</td>
                      <td className="tnum text-right">{l.planned || "–"}</td>
                      <td className="px-4 py-2 text-right">
                        <label htmlFor={`qty_${l.variantId}`} className="sr-only">Make how many {l.productName} {l.label}</label>
                        <input id={`qty_${l.variantId}`} name={`qty_${l.variantId}`} type="number" min={0} step={1} inputMode="numeric" defaultValue={l.suggested || ""} placeholder="0" className="input tnum w-24 text-right" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div className="grid gap-1">
                <label htmlFor="plannedFor" className="label">Production date (optional)</label>
                <input id="plannedFor" name="plannedFor" type="date" min={todayIst()} className="input" />
              </div>
              <div className="grid min-w-[16rem] flex-1 gap-1">
                <label htmlFor="notes" className="label">Notes (optional)</label>
                <input id="notes" name="notes" maxLength={500} className="input" placeholder="e.g. line 2, morning shift" />
              </div>
            </div>
            <p className="text-xs text-ink-faint">The Make column is filled with the suggestion; change or clear any line. Only lines with a quantity go into the run.</p>
          </ActionForm>
        )}
      </section>

      <section className="grid gap-3" aria-labelledby="runs-h">
        <h2 id="runs-h" className="text-lg font-bold">Production runs</h2>
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <caption className="sr-only">Open and recent production runs</caption>
            <thead className="border-b border-line text-left text-xs uppercase">
              <tr><th scope="col" className="px-4 py-3">Run</th><th scope="col">Status</th><th scope="col">Production date</th><th scope="col" className="text-right">Packs</th><th scope="col" className="px-4 text-right">Made</th><th scope="col" className="row-actions px-4">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {runs.map((r) => {
                const planned = r.items.reduce((t, i) => t + i.plannedQty, 0);
                const made = r.items.reduce((t, i) => t + i.producedQty, 0);
                return (
                  <tr key={r.id} className="hover:bg-leaf-50">
                    <td className="px-4 py-3">
                      <Link href={`/admin/production/${r.id}`} className="font-semibold text-leaf-700 hover:underline">{r.number}</Link>
                      <span className="block text-xs text-ink-faint">planned {fmtDay(r.createdAt)}</span>
                    </td>
                    <td><span className={`pill ${RUN_PILL[r.status]}`}>{RUN_STATUS_LABEL[r.status]}</span></td>
                    <td>{fmtDay(r.plannedFor)}</td>
                    <td className="tnum text-right">{r.items.length}</td>
                    <td className="tnum px-4 text-right">{made.toLocaleString("en-IN")} / {planned.toLocaleString("en-IN")}</td>
                    <td className="row-actions px-4"><RowActions label={`run ${r.number}`} view={`/admin/production/${r.id}`} del={made === 0 && (r.status === "PLANNED" || r.status === "CANCELLED") ? { action: deleteProductionRun, id: r.id, confirm: `Delete production run ${r.number}? This can't be undone.` } : undefined} /></td>
                  </tr>
                );
              })}
              {runs.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-ink-soft">No production runs yet. Plan one from the table above.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function Tile({ icon, label, value, sub, warn }: { icon: string; label: string; value: string; sub?: string; warn?: boolean }) {
  return (
    <div className="card flex items-center gap-3 p-4">
      <span className={`clay h-10 w-10 shrink-0 ${warn ? "bg-red-100 text-red-700" : "bg-leaf-100 text-leaf-700"}`} aria-hidden><Icon name={icon} /></span>
      <div>
        <dt className="text-xs text-ink-soft">{label}</dt>
        <dd className={`text-xl font-bold ${warn ? "text-red-700" : ""}`}>{value}</dd>
        {sub && <dd className={`text-xs ${warn ? "font-semibold text-red-700" : "text-ink-faint"}`}>{sub}</dd>}
      </div>
    </div>
  );
}
