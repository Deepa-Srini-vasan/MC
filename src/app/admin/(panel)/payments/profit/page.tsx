import { rupees } from "@/lib/core/money";
import { parseRange } from "@/lib/finance/reports";
import { pageGuard } from "../../guard";
import { PayForm } from "../PayForm";
import { fmtDay, PeriodFilter, Tabs, Tile } from "../ui";
import { saveCourierCost, saveVariantCosts } from "../../../paymentActions";
import { LOW_MARGIN_PCT, profitReport, variantCosts } from "./profit";

export const metadata = { title: "Profit" };

const r2 = (p: number) => rupees(p, { decimals: true });
const pct = (n: number | null) => (n == null ? "—" : `${n.toFixed(1)}%`);
const toRupeeInput = (p: number | null) => (p == null ? "" : (p / 100).toFixed(2));

export default async function ProfitPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await pageGuard("reports");
  const sp = await searchParams;
  const range = parseRange(sp);
  const [rep, variants] = await Promise.all([profitReport(range), variantCosts()]);
  const showAll = sp.packs === "all";
  const packs = showAll ? variants : variants.filter((v) => v.active);
  const noCost = variants.filter((v) => v.active && v.costPaise == null).length;

  const steps: { label: string; value: number; sign: "+" | "−" | "="; hint?: string; strong?: boolean }[] = [
    { label: "Revenue (ex-GST, before discounts)", value: rep.revenue, sign: "+" },
    { label: "Cost of goods", value: rep.cogs, sign: "−", hint: rep.missingLines ? `${rep.missingLines} order line${rep.missingLines === 1 ? "" : "s"} have no cost, so this is understated` : "From batch cost, or the pack's default cost" },
    { label: "Gross profit", value: rep.grossProfit, sign: "=", hint: `Margin ${pct(rep.grossMarginPct)}`, strong: true },
    { label: "Discounts, offers and points (ex-GST)", value: rep.discounts, sign: "−" },
    { label: "Shipping & COD charges collected (ex-GST)", value: rep.shippingIncome, sign: "+" },
    { label: "Courier cost estimate", value: rep.courierCost, sign: "−", hint: rep.courier == null ? "Not set — enter the average courier cost below" : `${rep.orders} orders × ${r2(rep.courier)}` },
    { label: "Gateway fees (ex-GST)", value: rep.gatewayFees, sign: "−", hint: `Plus ${r2(rep.gatewayFeeGst)} GST, claimable as input tax credit` },
    { label: "Refunds on these orders (ex-GST)", value: rep.refunds, sign: "−" },
    { label: "Net contribution", value: rep.net, sign: "=", hint: `${pct(rep.netMarginPct)} of revenue`, strong: true },
  ];

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Profit</h1>
          <p className="text-sm text-ink-soft">{fmtDay(range.from)} – {fmtDay(range.to)} · {rep.orders} order{rep.orders === 1 ? "" : "s"} confirmed or later (cancelled, RTO and refunded orders left out)</p>
        </div>
        <Tabs active="profit" />
      </div>

      <PeriodFilter base="/admin/payments/profit" from={range.from} to={range.to} preset={range.preset} />

      {rep.missingLines > 0 && (
        <p role="alert" className="rounded-xl border border-grain-300 bg-grain-50 px-4 py-3 text-sm">
          <b>Cost missing</b> on {rep.missingLines} order line{rep.missingLines === 1 ? "" : "s"} in this period, so profit is overstated. Add a cost per pack in the table at the bottom (or a cost on the stock batch).
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Revenue (ex-GST)" value={rupees(rep.revenue)} />
        <Tile label="Gross profit" value={rupees(rep.grossProfit)} sub={`Margin ${pct(rep.grossMarginPct)}`} tone={rep.grossMarginPct != null && rep.grossMarginPct < LOW_MARGIN_PCT ? "warn" : undefined} />
        <Tile label="Net contribution" value={rupees(rep.net)} sub={`${pct(rep.netMarginPct)} of revenue`} tone={rep.net < 0 ? "bad" : undefined} />
        <Tile label="Low-margin products" value={String(rep.lowMargin.length)} sub={`Gross margin under ${LOW_MARGIN_PCT}%`} tone={rep.lowMargin.length ? "warn" : undefined} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <section className="card overflow-hidden" aria-labelledby="pl-h">
          <h2 id="pl-h" className="border-b border-line px-5 py-3 font-bold">From revenue to net contribution</h2>
          <dl className="tnum divide-y divide-line text-sm">
            {steps.map((s) => (
              <div key={s.label} className={`grid grid-cols-[1fr_auto] gap-x-4 px-5 py-2.5 ${s.strong ? "bg-leaf-50 font-semibold" : ""}`}>
                <dt className="font-sans"><span aria-hidden className="mr-1 inline-block w-3 text-ink-faint">{s.sign}</span>{s.label}{s.hint && <span className="block pl-4 text-xs font-normal text-ink-faint">{s.hint}</span>}</dt>
                <dd className={s.value < 0 ? "text-red-700" : ""}>{s.sign === "−" && s.value ? "−" : ""}{r2(Math.abs(s.value))}{s.value < 0 && s.sign !== "−" ? " loss" : ""}</dd>
              </div>
            ))}
          </dl>
        </section>

        <div className="grid content-start gap-6">
          <section className="card grid gap-3 p-5" aria-labelledby="cc-h">
            <h2 id="cc-h" className="font-bold">Average courier cost per order</h2>
            <p className="text-xs text-ink-soft">What you pay the courier for an average parcel (including COD handling). Used only for this estimate; leave blank if unknown. Real per-shipment costs can replace it later.</p>
            <PayForm action={saveCourierCost} submitLabel="Save" buttonClass="btn-ghost" className="grid gap-2">
              <label htmlFor="avgCourier" className="label">Rupees per order</label>
              <input id="avgCourier" name="avgCourier" inputMode="decimal" defaultValue={toRupeeInput(rep.courier)} placeholder="e.g. 65" className="input tnum max-w-[12rem]" />
            </PayForm>
          </section>

          <section className="card overflow-hidden" aria-labelledby="lm-h">
            <h2 id="lm-h" className="border-b border-line px-5 py-3 font-bold">Low-margin products (under {LOW_MARGIN_PCT}%)</h2>
            {rep.lowMargin.length ? (
              <ul className="tnum divide-y divide-line text-sm">
                {rep.lowMargin.map((p) => (
                  <li key={p.productId} className="flex justify-between gap-3 px-5 py-2"><span className="font-sans">{p.name}</span><span className="font-semibold text-red-700">{pct(p.marginPct)}</span></li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-4 text-sm text-ink-soft">None in this period{rep.missingLines ? " (products with missing costs aren't checked)" : ""}.</p>
            )}
          </section>
        </div>
      </div>

      <section className="card overflow-hidden" aria-labelledby="pp-h">
        <h2 id="pp-h" className="border-b border-line px-5 py-3 font-bold">By product</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-xs uppercase text-ink-soft"><tr><th className="px-5 py-2">Product</th><th className="text-right">Units</th><th className="text-right">Revenue (ex-GST)</th><th className="text-right">Cost of goods</th><th className="text-right">Gross profit</th><th className="px-5 text-right">Margin</th></tr></thead>
            <tbody className="tnum divide-y divide-line">
              {rep.products.map((p) => (
                <tr key={p.productId}>
                  <td className="px-5 py-2 font-sans">{p.name}{p.missingUnits > 0 && <span className="block text-xs"><span className="pill bg-grain-100 text-grain-700">Cost missing</span> <span className="text-ink-faint">{p.missingUnits} unit{p.missingUnits === 1 ? "" : "s"} · {[...p.missingSkus].join(", ")}</span></span>}</td>
                  <td className="text-right">{p.units}</td>
                  <td className="text-right">{r2(p.revenue)}</td>
                  <td className="text-right">{r2(p.cogs)}</td>
                  <td className={`text-right ${p.profit < 0 ? "text-red-700" : ""}`}>{r2(p.profit)}</td>
                  <td className={`px-5 text-right font-semibold ${p.marginPct != null && p.marginPct < LOW_MARGIN_PCT ? "text-red-700" : ""}`}>{pct(p.marginPct)}{p.missingUnits > 0 && p.marginPct != null ? "*" : ""}</td>
                </tr>
              ))}
              {rep.products.length === 0 && <tr><td colSpan={6} className="px-5 py-6 text-center text-ink-soft">No sales in this period.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="border-t border-line px-5 py-2 text-xs text-ink-faint">Revenue is before order-level discounts, which are taken off in the summary above. * Margin calculated on the units that have a cost.</p>
      </section>

      <section id="costs" className="card overflow-hidden" aria-labelledby="vc-h">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
          <div>
            <h2 id="vc-h" className="font-bold">Cost per pack</h2>
            <p className="text-xs text-ink-soft">Default purchase/production cost per unit, used when a stock batch has no cost of its own.{noCost ? ` ${noCost} active pack${noCost === 1 ? "" : "s"} still need a cost.` : ""}</p>
          </div>
          <a href={showAll ? "?#costs" : "?packs=all#costs"} className="text-sm font-semibold text-leaf-700 underline">{showAll ? "Show active packs only" : "Include inactive packs"}</a>
        </div>
        <PayForm action={saveVariantCosts} submitLabel="Save costs" pendingLabel="Saving…" className="grid gap-3 pb-4" footerClass="px-5">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <thead className="text-left text-xs uppercase text-ink-soft"><tr><th className="px-5 py-2">Pack</th><th className="text-right">Price</th><th className="text-right">Ex-GST</th><th className="px-3">Cost per unit (₹)</th><th className="text-right">Latest batch cost</th><th className="px-5 text-right">Margin</th></tr></thead>
              <tbody className="tnum divide-y divide-line">
                {packs.map((v) => (
                  <tr key={v.id} className={v.active ? "" : "text-ink-faint"}>
                    <td className="px-5 py-2 font-sans">{v.product}<span className="block text-xs text-ink-faint">{v.label} · {v.sku}{v.active ? "" : " · inactive"}</span></td>
                    <td className="text-right">{r2(v.pricePaise)}</td>
                    <td className="text-right">{r2(v.exGst)}</td>
                    <td className="px-3"><label className="sr-only" htmlFor={`cost_${v.id}`}>Cost per unit for {v.product} {v.label}</label><input id={`cost_${v.id}`} name={`cost_${v.id}`} inputMode="decimal" defaultValue={toRupeeInput(v.costPaise)} placeholder="—" className="input w-28 py-1.5 text-right" /></td>
                    <td className="text-right text-xs">{v.latestBatch ? <>{r2(v.latestBatch.costPaise!)}<span className="block text-ink-faint">{v.latestBatch.batchNo}</span></> : "—"}</td>
                    <td className={`px-5 text-right ${v.marginPct != null && v.marginPct < LOW_MARGIN_PCT ? "font-semibold text-red-700" : ""}`}>{pct(v.marginPct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </PayForm>
      </section>
    </div>
  );
}
