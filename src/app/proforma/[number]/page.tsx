import { notFound } from "next/navigation";
import Image from "next/image";
import type { Metadata } from "next";
import { db } from "@/lib/core/db";
import { currentBusiness } from "@/lib/b2b/b2b";
import { rupees } from "@/lib/core/money";
import { isIntraState } from "@/lib/finance/tax";
import { getSettings } from "@/lib/core/settings";
import { getStoreContent, getStoreLegal, LEGAL_ENTITY } from "@/lib/content/storeContent";
import { PrintButton } from "../../invoice/[number]/PrintButton";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Proforma invoice", robots: { index: false } };

const r2 = (p: number) => rupees(p, { decimals: true });
/** Taxable value and tax inside a GST-inclusive amount. */
const split = (gross: number, pct: number) => {
  const taxable = Math.round((gross * 100) / (100 + pct));
  return { taxable, tax: gross - taxable };
};

/**
 * Proforma invoice for a priced quote (QA-193): what the business's accounts team needs to raise a PO or pay in
 * advance. Not a tax invoice; the tax invoice is issued with the order.
 */
export default async function ProformaPage({ params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  const b = await currentBusiness();
  if (!b || b.status !== "APPROVED") notFound();
  const q = await db.quote.findFirst({
    where: { number, businessId: b.id, status: { in: ["SENT", "ACCEPTED"] } },
    include: { items: { include: { variant: { include: { product: { select: { name: true, hsnCode: true, gstRatePct: true } } } } } } },
  });
  if (!q || q.items.some((i) => i.unitPaise == null)) notFound();
  const [settings, legal, store] = await Promise.all([getSettings(), getStoreLegal(), getStoreContent()]);
  const intra = isIntraState(b.state);
  const lines = q.items.map((i) => {
    const gross = i.unitPaise! * i.qty;
    return { id: i.id, name: i.variant.product.name, label: i.variant.label, sku: i.variant.sku, hsn: i.variant.product.hsnCode, pct: i.variant.product.gstRatePct, qty: i.qty, unit: i.unitPaise!, gross, ...split(gross, i.variant.product.gstRatePct) };
  });
  const freight = q.freightPaise ? split(q.freightPaise, settings.shippingGstPct) : null;
  const taxable = lines.reduce((s, l) => s + l.taxable, 0) + (freight?.taxable ?? 0);
  const tax = lines.reduce((s, l) => s + l.tax, 0) + (freight?.tax ?? 0);
  const total = taxable + tax;

  return (
    <div className="mx-auto max-w-4xl bg-white p-6 text-sm text-ink print:p-0 sm:p-10">
      <div className="mb-6 flex justify-end gap-2 print:hidden"><a href={`/b2b/quotes/${q.number}`} className="btn-ghost px-3 py-1.5 text-sm">← Back to quote</a><PrintButton /></div>
      <header className="flex flex-wrap justify-between gap-6 border-b-2 border-ink pb-4">
        <div>
          <Image src="/brand/nutri-foodzee-logo.webp" alt="Nutri Foodzee" width={150} height={58} className="mb-2 h-12 w-auto" priority />
          <h1 className="text-xl font-bold">{LEGAL_ENTITY}</h1>
          <p>{store.address}</p>
          <p>GSTIN: <span className="font-mono">{legal.gstin || "[to be added]"}</span> · FSSAI: <span className="font-mono">{legal.fssai || "[to be added]"}</span></p>
        </div>
        <div className="text-right">
          <p className="text-lg font-bold">PROFORMA INVOICE</p>
          <p>Reference: <b>{q.number}</b></p>
          <p>Date: {(q.sentAt ?? q.createdAt).toLocaleDateString("en-IN")}</p>
          {q.validUntil && <p>Valid until: {q.validUntil.toLocaleDateString("en-IN")}</p>}
          <p>Place of supply: {b.state}</p>
        </div>
      </header>
      <section className="border-b border-line py-4">
        <p className="text-xs font-semibold uppercase text-ink-soft">Bill to</p>
        <p className="font-semibold">{b.businessName}</p>
        <p>{b.line1}{b.line2 ? `, ${b.line2}` : ""}, {b.city}, {b.state} {b.pincode}</p>
        <p>GSTIN: <span className="font-mono">{b.gstin}</span></p>
      </section>
      <table className="mt-4 w-full text-xs">
        <thead className="border-b border-ink text-left">
          <tr><th className="py-2">Item</th><th>HSN</th><th className="text-right">Qty</th><th className="text-right">Rate (incl. GST)</th><th className="text-right">Taxable</th><th className="text-right">GST</th><th className="text-right">Amount</th></tr>
        </thead>
        <tbody className="tnum divide-y divide-line">
          {lines.map((l) => (
            <tr key={l.id}>
              <td className="py-2 font-sans">{l.name}<span className="block text-ink-faint">{l.label} · {l.sku}</span></td>
              <td>{l.hsn}</td>
              <td className="text-right">{l.qty}</td>
              <td className="text-right">{r2(l.unit)}</td>
              <td className="text-right">{r2(l.taxable)}</td>
              <td className="text-right">{r2(l.tax)}<span className="block text-ink-faint">{l.pct}%</span></td>
              <td className="text-right">{r2(l.gross)}</td>
            </tr>
          ))}
          {freight && (
            <tr><td className="py-2">Freight</td><td>996812</td><td /><td /><td className="text-right">{r2(freight.taxable)}</td><td className="text-right">{r2(freight.tax)}<span className="block text-ink-faint">{settings.shippingGstPct}%</span></td><td className="text-right">{r2(q.freightPaise)}</td></tr>
          )}
        </tbody>
      </table>
      <dl className="tnum ml-auto mt-4 grid max-w-xs gap-1">
        <div className="flex justify-between"><dt>Taxable value</dt><dd>{r2(taxable)}</dd></div>
        {intra ? (
          <>
            <div className="flex justify-between"><dt>CGST</dt><dd>{r2(Math.floor(tax / 2))}</dd></div>
            <div className="flex justify-between"><dt>SGST</dt><dd>{r2(tax - Math.floor(tax / 2))}</dd></div>
          </>
        ) : (
          <div className="flex justify-between"><dt>IGST</dt><dd>{r2(tax)}</dd></div>
        )}
        <div className="flex justify-between border-t border-ink pt-1 text-base font-bold"><dt>Total</dt><dd>{r2(total)}</dd></div>
      </dl>
      {q.salesNote && <p className="mt-4"><b>Note:</b> {q.salesNote}</p>}
      <footer className="mt-8 border-t border-line pt-3 text-xs text-ink-soft">
        <p>This is a proforma invoice, not a tax invoice. Prices are as quoted and valid until the date shown. The GST tax invoice is issued when the order is placed and dispatched.</p>
        <p className="mt-6 text-right">For {LEGAL_ENTITY}<br /><br />Authorised signatory</p>
      </footer>
    </div>
  );
}
