import { notFound } from "next/navigation";
import Image from "next/image";
import type { Metadata } from "next";
import { viewerFor } from "@/lib/auth/auth";
import { invoiceOrderFor } from "@/lib/orders/invoiceOrder";
import { rupees } from "@/lib/core/money";
import { orderTaxLines } from "@/lib/finance/tax";
import { getSettings } from "@/lib/core/settings";
import { PrintButton } from "./PrintButton";
import { parseOffersApplied } from "@/lib/marketing/offers";
import { orderBoxNames } from "@/lib/catalog/bundles";
import { getStoreContent, getStoreLegal, LEGAL_ENTITY } from "@/lib/content/storeContent";
import { paymentStatusLabel } from "@/lib/orders/paymentStatus";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Tax invoice", robots: { index: false } };

const r2 = (p: number) => rupees(p, { decimals: true });

export default async function InvoicePage({ params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  const s = await viewerFor("orders");
  if (!s) notFound();
  const order = await invoiceOrderFor(number, s);
  if (!order) notFound();
  const [settings, legal, store] = await Promise.all([getSettings(), getStoreLegal(), getStoreContent()]);

  // Same calculation the GST reports use, so invoices and returns always agree.
  const { intra, lines: rows, totals: split } = orderTaxLines(order, settings.shippingGstPct);
  const giftIds = new Set(order.items.filter((i) => i.isFreeGift).map((i) => i.id));
  const offers = parseOffersApplied(order.offersApplied).filter((o) => o.discountPaise > 0);
  // Build-your-own box: each pack line notes the box it was sold in (the box saving is already in its amount).
  const boxNames = await orderBoxNames(order);
  const boxOf = new Map(order.items.filter((i) => i.bundleKey).map((i) => [i.id, boxNames.get(i.bundleKey!) ?? "Box"]));
  const otherDiscount = order.discountPaise - order.offerDiscountPaise;

  return (
    <div className="mx-auto max-w-4xl bg-white p-6 text-sm text-ink print:p-0 sm:p-10">
      <div className="mb-6 flex justify-end gap-2 print:hidden"><a href={`/invoice/${order.number}/pdf`} className="btn-ghost px-3 py-1.5 text-sm">Download PDF</a><PrintButton /></div>
      <header className="flex flex-wrap justify-between gap-6 border-b-2 border-ink pb-4">
        <div>
          <Image src="/brand/nutri-foodzee-logo.webp" alt="Nutri Foodzee" width={150} height={58} className="mb-2 h-12 w-auto" priority />
          <h1 className="text-xl font-bold">{LEGAL_ENTITY}</h1>
          <p>{store.address}</p>
          <p>GSTIN: <span className="font-mono">{legal.gstin || "[to be added]"}</span> · FSSAI: <span className="font-mono">{legal.fssai || "[to be added]"}</span></p>
        </div>
        <div className="text-right">
          <p className="text-lg font-bold">TAX INVOICE</p>
          <p>Invoice no: <b>{order.number}</b></p>
          <p>Date: {order.createdAt.toLocaleDateString("en-IN")}</p>
          <p>Place of supply: {order.shipState}</p>
        </div>
      </header>
      <section className="grid gap-4 border-b border-line py-4 sm:grid-cols-2">
        <div>
          <p className="text-xs font-semibold uppercase text-ink-soft">Bill / ship to</p>
          {order.business && order.business.businessName !== order.shipName && <p className="font-semibold">{order.business.businessName}</p>}
          <p className="font-semibold">{order.shipName}</p>
          <p>{order.shipLine1}{order.shipLine2 ? `, ${order.shipLine2}` : ""}</p>
          <p>{order.shipCity}, {order.shipState} {order.shipPincode}</p>
          <p>Phone: {order.shipPhone}</p>
          {order.gstin && <p>GSTIN: <span className="font-mono">{order.gstin}</span></p>}
        </div>
        <div className="sm:text-right">
          <p className="text-xs font-semibold uppercase text-ink-soft">Payment</p>
          <p>{order.paymentMethod === "COD" ? "Cash on delivery" : order.paymentMethod === "WALLET" ? "Store wallet" : "Online"} · {paymentStatusLabel(order.paymentStatus)}</p>
          {order.walletPaise > 0 && <p>Paid from store wallet {r2(order.walletPaise)}</p>}
          {order.paymentRef && <p className="font-mono text-xs">{order.paymentRef}</p>}
          {order.poNumber && <p>Buyer PO: {order.poNumber}</p>}
          {order.dueDate && <p>Payment due: {order.dueDate.toLocaleDateString("en-IN")}</p>}
          {order.ewayBillNo && <p>E-way bill: <span className="font-mono">{order.ewayBillNo}</span></p>}
          {order.irn && <p className="break-all text-xs">IRN: <span className="font-mono">{order.irn}</span></p>}
        </div>
      </section>
      <div className="overflow-x-auto">
        <table className="mt-4 w-full min-w-[640px] border-collapse">
          <thead>
            <tr className="border-b border-ink text-left text-xs uppercase">
              <th className="py-2">Item</th><th>HSN</th><th>Batch</th><th className="text-right">Qty</th>
              <th className="text-right">Taxable value</th><th className="text-right">GST %</th>
              {intra ? (<><th className="text-right">CGST</th><th className="text-right">SGST</th></>) : <th className="text-right">IGST</th>}
              <th className="text-right">Total</th>
            </tr>
          </thead>
          <tbody className="tnum">
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-line align-top">
                <td className="py-2">{r.description}{giftIds.has(r.key) && <b className="ml-1 text-xs">(Free gift · no charge)</b>}{r.variantLabel ? <span className="block text-xs text-ink-soft">{r.variantLabel} · {r.sku}</span> : null}{boxOf.has(r.key) && <span className="block text-xs text-ink-soft">In box: {boxOf.get(r.key)}</span>}</td>
                <td>{r.hsn}</td><td className="text-xs">{r.batches}</td><td className="text-right">{r.qty}</td>
                <td className="text-right">{r2(r.taxable)}</td><td className="text-right">{r.rate}%</td>
                {intra ? (<><td className="text-right">{r2(r.cgst)}</td><td className="text-right">{r2(r.sgst)}</td></>) : <td className="text-right">{r2(r.igst)}</td>}
                <td className="text-right">{r2(r.gross)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="tnum ml-auto mt-4 grid max-w-xs gap-1">
        {offers.map((o, n) => <div key={`${o.id}-${n}`} className="flex justify-between gap-3"><dt>{o.type === "BOX" ? `Box saving: ${o.label}` : `Offer: ${o.label}`}</dt><dd>−{r2(o.discountPaise)}</dd></div>)}
        {otherDiscount > 0 && <div className="flex justify-between"><dt>Discount applied{order.couponCode ? ` (${order.couponCode})` : order.subscriptionId ? " (subscription)" : ""}</dt><dd>−{r2(otherDiscount)}</dd></div>}
        {order.pointsValuePaise > 0 && <div className="flex justify-between"><dt>Loyalty points redeemed</dt><dd>−{r2(order.pointsValuePaise)}</dd></div>}
        {intra ? (<><div className="flex justify-between"><dt>CGST</dt><dd>{r2(split.cgst)}</dd></div><div className="flex justify-between"><dt>SGST</dt><dd>{r2(split.sgst)}</dd></div></>)
          : <div className="flex justify-between"><dt>IGST</dt><dd>{r2(split.igst)}</dd></div>}
        <div className="flex justify-between border-t-2 border-ink pt-1 text-base font-bold"><dt>Grand total</dt><dd>{r2(order.totalPaise)}</dd></div>
        {order.walletPaise > 0 && <div className="flex justify-between"><dt>Paid from store wallet</dt><dd>−{r2(order.walletPaise)}</dd></div>}
        {order.paymentMethod === "COD" && order.codAdvancePaid && (
          <>
            <div className="flex justify-between"><dt>Advance paid online{order.codAdvanceRef ? ` (${order.codAdvanceRef})` : ""}</dt><dd>−{r2(Math.max(0, order.amountPaidPaise - order.walletPaise))}</dd></div>
            <div className="flex justify-between font-semibold"><dt>{order.paymentStatus === "PAID" ? "Balance paid on delivery" : "Balance due on delivery"}</dt><dd>{r2(Math.max(0, order.totalPaise - order.amountPaidPaise))}</dd></div>
          </>
        )}
      </dl>
      <div className="mt-10 flex justify-end">
        <div className="text-right">
          <p>For {LEGAL_ENTITY}</p>
          <p className="mt-12 border-t border-ink pt-1 text-xs">Authorised signatory</p>
        </div>
      </div>
      <p className="mt-6 text-xs text-ink-soft">This is a computer-generated invoice. Prices are inclusive of GST. Goods once sold are returnable only if damaged, wrong or expired on delivery and reported within 48 hours.</p>
    </div>
  );
}
