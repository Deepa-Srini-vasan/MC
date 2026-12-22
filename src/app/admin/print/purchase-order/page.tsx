import Link from "next/link";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { getStoreContent } from "@/lib/content/storeContent";
import { PO_STATUS_LABEL, fmtDay, isIntraStateSupplier, lineAmounts, rupeesInWords, splitGst } from "@/lib/inventory/purchasing";
import { pageGuard } from "../../(panel)/guard";
import { PrintButton } from "../PrintButton";
import { getStoreLegal } from "@/lib/content/storeContent";

export const metadata = { title: "Purchase order" };

const r2 = (p: number) => rupees(p, { decimals: true });

/** A4 purchase order to print or save as PDF (Print → Save as PDF). */
export default async function PrintPurchaseOrder({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageGuard("inventory");
  const sp = await searchParams;
  const id = typeof sp.id === "string" ? sp.id : "";
  const [po, content] = await Promise.all([
    id ? db.purchaseOrder.findUnique({ where: { id }, include: { supplier: true, items: { orderBy: { id: "asc" }, include: { variant: { select: { sku: true } } } } } }) : null,
    getStoreContent(),
  ]);
  if (!po) {
    return (
      <div className="mx-auto max-w-3xl p-8">
        <p className="card p-6 text-center text-ink-soft">Purchase order not found. <Link href="/admin/purchase-orders" className="underline">Back to purchase orders</Link></p>
      </div>
    );
  }
  const s = po.supplier;
  const intra = isIntraStateSupplier(s.state);
  const gst = splitGst(po.taxPaise, intra);
  const storeGstin = (await getStoreLegal()).gstin;
  const draft = po.status === "DRAFT";

  return (
    <div className="mx-auto max-w-4xl p-4 text-sm sm:p-8 print:max-w-none print:p-0">
      <style>{`@page { size: A4; margin: 12mm; } @media print { thead { display: table-header-group; } tr { break-inside: avoid; } }`}</style>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/admin/purchase-orders/${po.id}`} className="text-sm text-ink-soft hover:underline">← {po.number}</Link>
        <span className="text-xs text-ink-soft">Use “Save as PDF” in the print dialog to download.</span>
        <PrintButton auto={false} label="Print / save PDF" />
      </div>

      <article className="grid gap-5">
        <header className="flex flex-wrap justify-between gap-6 border-b-2 border-ink pb-4">
          <div>
            <h1 className="text-xl font-bold">MM Nutri Foodzee Pvt Ltd</h1>
            <p>{content.address}</p>
            {(content.phone || content.email) && <p>{[content.phone, content.email].filter(Boolean).join(" · ")}</p>}
            <p>GSTIN: <span className="font-mono">{storeGstin || "[to be added]"}</span></p>
          </div>
          <div className="text-right">
            <p className="text-lg font-bold tracking-wide">PURCHASE ORDER{draft ? " (DRAFT)" : ""}</p>
            <p>PO no: <b>{po.number}</b></p>
            <p>Date: {fmtDay(po.sentAt ?? po.createdAt)}</p>
            {po.expectedAt && <p>Deliver by: <b>{fmtDay(po.expectedAt)}</b></p>}
            {["CANCELLED", "CLOSED"].includes(po.status) && <p className="font-bold uppercase">{PO_STATUS_LABEL[po.status]}</p>}
          </div>
        </header>

        <section className="grid gap-4 sm:grid-cols-2 print:grid-cols-2">
          <div>
            <p className="text-xs font-semibold uppercase text-ink-soft">Supplier</p>
            <p className="font-semibold">{s.name}</p>
            {s.contactName && <p>Attn: {s.contactName}</p>}
            {s.line1 && <p>{s.line1}</p>}
            {(s.city || s.state || s.pincode) && <p>{[s.city, s.state].filter(Boolean).join(", ")} {s.pincode ?? ""}</p>}
            {s.phone && <p>Phone: {s.phone}</p>}
            {s.email && <p>Email: {s.email}</p>}
            {s.gstin && <p>GSTIN: <span className="font-mono">{s.gstin}</span></p>}
          </div>
          <div className="sm:text-right print:text-right">
            <p className="text-xs font-semibold uppercase text-ink-soft">Deliver to</p>
            <p className="font-semibold">MM Nutri Foodzee Pvt Ltd</p>
            <p>{content.address}</p>
            <p className="mt-2">Payment terms: {s.paymentDays ? `${s.paymentDays} days from invoice` : "On delivery"}</p>
            <p>Tax: {intra ? "CGST + SGST (intra-state)" : "IGST (inter-state)"}</p>
          </div>
        </section>

        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-ink text-left text-xs uppercase">
              <th className="py-2 pr-2">#</th><th>Item</th><th>HSN</th><th className="text-right">Qty</th><th className="text-right">Rate</th>
              <th className="text-right">Taxable</th><th className="text-right">GST</th><th className="text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="tnum">
            {po.items.map((i, n) => {
              const a = lineAmounts(i.qty, i.unitCostPaise, i.gstRatePct);
              return (
                <tr key={i.id} className="border-b border-line align-top">
                  <td className="py-1.5 pr-2">{n + 1}</td>
                  <td>{i.description}{i.variant && <span className="block font-mono text-xs text-ink-soft">{i.variant.sku}</span>}</td>
                  <td>{i.hsnCode ?? ""}</td>
                  <td className="text-right">{i.qty.toLocaleString("en-IN")} {i.unit}</td>
                  <td className="text-right">{r2(i.unitCostPaise)}</td>
                  <td className="text-right">{r2(a.taxable)}</td>
                  <td className="text-right">{i.gstRatePct}%<span className="block text-xs">{r2(a.tax)}</span></td>
                  <td className="text-right">{r2(a.total)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <section className="grid gap-4 sm:grid-cols-[1fr_18rem] print:grid-cols-[1fr_18rem]">
          <div className="grid content-start gap-2">
            <p><span className="text-xs font-semibold uppercase text-ink-soft">Amount in words</span><br /><b>{rupeesInWords(po.totalPaise)}</b></p>
            {po.notes && <p className="whitespace-pre-line"><span className="text-xs font-semibold uppercase text-ink-soft">Notes</span><br />{po.notes}</p>}
          </div>
          <dl className="tnum grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5">
            <dt>Taxable value</dt><dd className="text-right">{r2(po.subtotalPaise)}</dd>
            {intra ? (
              <><dt>CGST</dt><dd className="text-right">{r2(gst.cgst)}</dd><dt>SGST</dt><dd className="text-right">{r2(gst.sgst)}</dd></>
            ) : (
              <><dt>IGST</dt><dd className="text-right">{r2(gst.igst)}</dd></>
            )}
            {po.freightPaise > 0 && <><dt>Freight</dt><dd className="text-right">{r2(po.freightPaise)}</dd></>}
            <dt className="border-t border-ink pt-1 text-base font-bold">Total</dt><dd className="border-t border-ink pt-1 text-right text-base font-bold">{r2(po.totalPaise)}</dd>
          </dl>
        </section>

        <section className="grid gap-1 border-t border-line pt-3 text-xs">
          <p className="font-semibold uppercase text-ink-soft">Terms</p>
          <ol className="list-decimal space-y-0.5 pl-5">
            <li>Please quote PO number {po.number} on your invoice, delivery challan and every carton.</li>
            <li>Goods must match the agreed specification, carry batch number, manufacture and expiry dates, and meet FSSAI labelling rules.</li>
            <li>Food products must have at least 80% of their shelf life remaining on delivery.</li>
            <li>Rates are exclusive of GST; GST is payable as shown. Your GST invoice must show our GSTIN.</li>
            <li>We may reject goods that are damaged, short-dated or not as ordered. Partial deliveries only with our agreement.</li>
            <li>Payment {s.paymentDays ? `within ${s.paymentDays} days of a correct invoice` : "on delivery against a correct invoice"}, by bank transfer.</li>
          </ol>
        </section>

        <footer className="mt-10 flex flex-wrap justify-between gap-6 text-sm">
          <p className="text-xs text-ink-soft">This is a purchase order, not a tax invoice.</p>
          <div className="text-center">
            <div className="mb-1 h-12 w-56 border-b border-ink" aria-hidden />
            <p>Authorised signatory</p>
            <p className="text-xs text-ink-soft">For MM Nutri Foodzee Pvt Ltd</p>
          </div>
        </footer>
      </article>
    </div>
  );
}
