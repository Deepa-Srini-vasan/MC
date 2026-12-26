import { Fragment } from "react";
import Link from "next/link";
import { pageGuard } from "../../(panel)/guard";
import { PrintButton } from "../PrintButton";
import { ItemPhoto } from "../../(panel)/orders/ItemPhoto";
import { Barcode } from "@/components/Barcode";
import { BRAND, fromAddress, ordersForPrint, parseIds } from "../orders";
import { rupees } from "@/lib/core/money";
import { codBalancePaise } from "@/lib/orders/codRisk";
import { orderBoxNames } from "@/lib/catalog/bundles";
import { PRIORITY_LABEL } from "@/lib/orders/orderTagStyle";

export const metadata = { title: "Packing slips" };

export default async function PackingSlips({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageGuard("orders");
  const ids = parseIds(await searchParams);
  const [orders, from] = await Promise.all([ids.length ? ordersForPrint(ids) : [], fromAddress()]);
  // Build-your-own boxes: their packs are picked together under "Box: <name>".
  const boxNames = await Promise.all(orders.map((o) => orderBoxNames(o)));

  return (
    <div className="mx-auto max-w-3xl p-4 text-sm sm:p-8 print:max-w-none print:p-0">
      <style>{`@page { size: A4; margin: 12mm; }`}</style>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/admin/orders" className="text-sm text-ink-soft hover:underline">← Orders</Link>
        <span className="text-ink-soft">{orders.length} packing slip{orders.length === 1 ? "" : "s"}</span>
        {orders.length > 0 && <PrintButton />}
      </div>
      {orders.length === 0 && <p className="card p-6 text-center text-ink-soft">No orders found. Tick orders on the orders list and choose “Print packing slips”.</p>}
      {orders.map((o, idx) => {
        const units = o.items.reduce((s, i) => s + i.qty, 0);
        // Gift orders travel without prices: this slip goes in the box.
        const gift = o.giftWrap || !!o.giftMessage || !!o.giftFrom;
        return (
          <article key={o.id} className={`grid gap-4 ${idx < orders.length - 1 ? "mb-10 border-b-2 border-dashed border-line pb-10 print:mb-0 print:border-0 print:pb-0 print:break-after-page" : ""}`}>
            <header className="flex flex-wrap justify-between gap-4 border-b-2 border-ink pb-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Packing slip · {BRAND}</p>
                <h1 className="text-2xl font-bold">{o.number}</h1>
                <p>Ordered {o.createdAt.toLocaleDateString("en-IN")}{o.business ? ` · ${o.business.businessName}` : ""}</p>
              </div>
              <div className="text-right">
                <Barcode value={o.number} height={40} className="mb-1" showText={false} />
                <p className="text-lg font-bold">{o.paymentMethod === "COD" ? (gift ? "COD · amount on courier label" : `COD · collect ${rupees(codBalancePaise(o), { decimals: true })}`) : "PREPAID"}</p>
                {o.express && <p className="text-lg font-extrabold">EXPRESS DELIVERY</p>}
                {!gift && o.paymentMethod === "COD" && o.amountPaidPaise > 0 && <p className="text-xs">{o.walletPaise > 0 ? `Already paid ${rupees(o.amountPaidPaise, { decimals: true })} (wallet${o.amountPaidPaise > o.walletPaise ? " + advance" : ""})` : `Advance ${rupees(o.amountPaidPaise, { decimals: true })} paid online`}</p>}
                <p>{units} unit{units === 1 ? "" : "s"} · {o.items.length} line{o.items.length === 1 ? "" : "s"}</p>
                {o.awb && <p className="font-mono text-xs">{o.courier} · {o.awb}</p>}
              </div>
            </header>
            {/* Staff notes for the packer. Left off gift slips: those go in the box. */}
            {!gift && (o.priority > 0 || o.tags.length > 0) && (
              <p className="flex flex-wrap items-center gap-1.5 text-xs" aria-label="Priority and tags">
                {o.priority > 0 && <span className="rounded border-2 border-ink px-2 py-0.5 font-black uppercase">{PRIORITY_LABEL[o.priority]} priority</span>}
                {o.tags.map((t) => <span key={t.tag.id} className="rounded border border-ink px-2 py-0.5 font-semibold">{t.tag.name}</span>)}
              </p>
            )}
            {gift && (
              <section className="grid gap-2 rounded-lg border-4 border-ink p-4" aria-label="Gift order">
                <p className="text-2xl font-black uppercase tracking-wide">GIFT — no prices, include message card</p>
                <p className="text-base font-semibold">{o.giftWrap ? "Gift wrap this parcel. " : ""}Do not put the invoice or any bill in the box.</p>
                {o.giftMessage && <p className="whitespace-pre-line rounded border border-line p-2 text-base italic">“{o.giftMessage}”</p>}
                {o.giftFrom && <p>From: <b>{o.giftFrom}</b></p>}
                <Link href={`/admin/print/gift-card?ids=${o.id}`} target="_blank" className="justify-self-start text-sm font-semibold underline print:hidden">Print the message card</Link>
              </section>
            )}
            <section className="grid gap-4 sm:grid-cols-2 print:grid-cols-2">
              <div>
                <p className="text-xs font-semibold uppercase text-ink-soft">Ship to</p>
                <p className="font-semibold">{o.shipName}</p>
                <p>{o.shipLine1}{o.shipLine2 ? `, ${o.shipLine2}` : ""}</p>
                <p>{o.shipCity}, {o.shipState} <b>{o.shipPincode}</b></p>
                <p>Phone: {o.shipPhone}</p>
              </div>
              <div className="sm:text-right print:text-right">
                <p className="text-xs font-semibold uppercase text-ink-soft">From</p>
                <p className="font-semibold">{from.name}</p>
                <p>{from.address}</p>
              </div>
            </section>
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-ink text-left text-xs uppercase">
                  <th className="w-8 py-2" aria-label="Picked"></th>
                  <th className="py-2">SKU</th>
                  <th>Item</th>
                  <th>Pick from batch</th>
                  <th className="text-right">Qty</th>
                </tr>
              </thead>
              <tbody>
                {[...o.items.filter((i) => !i.bundleKey), ...o.items.filter((i) => i.bundleKey)].map((i, n, all) => (
                  <Fragment key={i.id}>
                  {i.bundleKey && all[n - 1]?.bundleKey !== i.bundleKey && (
                    <tr className="border-b border-ink bg-black/[.03]">
                      <td colSpan={5} className="py-1.5 font-bold">
                        Box: {boxNames[idx].get(i.bundleKey) ?? "Box"} <span className="font-normal text-ink-soft">· {o.items.filter((x) => x.bundleKey === i.bundleKey).reduce((s, x) => s + x.qty, 0)} units, pack together</span>
                      </td>
                    </tr>
                  )}
                  <tr className={`border-b border-line align-top ${i.bundleKey ? "[&>td:nth-child(3)]:pl-4" : ""}`}>
                    <td className="py-2"><span className="inline-block h-4 w-4 border border-ink" aria-hidden /></td>
                    <td className="py-2 font-mono text-xs">{i.sku}</td>
                    <td className="flex items-start gap-2 py-2"><ItemPhoto photo={{ name: i.productName, ...i.variant.product }} className="h-10 w-10" /><span>{i.isFreeGift && <b className="mr-1 border border-ink px-1 text-xs">FREE GIFT</b>}{i.productName}<span className="block text-xs text-ink-soft">{i.variantLabel}</span></span></td>
                    <td className="py-2 text-xs">
                      {i.allocations.map((a) => (
                        <span key={a.id} className="block"><span className="font-mono">{a.batch.batchNo}</span> × {a.qty} <span className="text-ink-soft">(exp {a.batch.expiryDate.toLocaleDateString("en-IN")})</span></span>
                      ))}
                      {i.allocations.length === 0 && <span className="text-ink-soft">No batch reserved</span>}
                    </td>
                    <td className="tnum py-2 text-right text-base font-bold">{i.qty}</td>
                  </tr>
                  </Fragment>
                ))}
              </tbody>
              <tfoot>
                <tr><td colSpan={4} className="py-2 text-right font-semibold">Total units</td><td className="tnum py-2 text-right text-base font-bold">{units}</td></tr>
              </tfoot>
            </table>
            {o.notes && <p className="rounded border border-line p-2"><b>Note:</b> {o.notes}</p>}
            <p className="mt-4 text-xs text-ink-soft">Packed by ____________ · Checked by ____________ · Date ________</p>
          </article>
        );
      })}
    </div>
  );
}
