import { db } from "@/lib/core/db";
import { PdfDoc, A4, fit, wrap } from "@/lib/core/pdf";
import { rupees } from "@/lib/core/money";
import { isIntraState } from "@/lib/finance/tax";
import { getSettings } from "@/lib/core/settings";
import { getStoreContent, getStoreLegal, LEGAL_ENTITY } from "@/lib/content/storeContent";

/**
 * A priced quote as a PDF proforma invoice (QA-145): the same figures as /proforma/<no.>, as a file the
 * business can forward to its accounts team or attach to a PO. Not a tax invoice.
 */
const r2 = (p: number) => rupees(p, { decimals: true });
const M = 36;
const split = (gross: number, pct: number) => {
  const taxable = Math.round((gross * 100) / (100 + pct));
  return { taxable, tax: gross - taxable };
};

/** A sent or accepted quote with every line priced, or null. businessId limits it to one business. */
export async function pricedQuote(number: string, businessId?: string) {
  const q = await db.quote.findFirst({
    where: { number, ...(businessId ? { businessId } : {}), status: { in: ["SENT", "ACCEPTED"] } },
    include: { business: true, items: { include: { variant: { include: { product: { select: { name: true, hsnCode: true, gstRatePct: true } } } } } } },
  });
  return q && q.items.every((i) => i.unitPaise != null) ? q : null;
}

export async function quotePdf(q: NonNullable<Awaited<ReturnType<typeof pricedQuote>>>): Promise<Buffer> {
  const [settings, legal, store] = await Promise.all([getSettings(), getStoreLegal(), getStoreContent()]);
  const b = q.business;
  const intra = isIntraState(b.state);
  const doc = new PdfDoc();
  const right = A4.w - M;
  doc.text(M, M, LEGAL_ENTITY, { size: 14, bold: true });
  const addr = wrap(store.address, 330, 9, 2);
  addr.forEach((l, i) => doc.text(M, M + 18 + i * 11, l));
  doc.text(M, M + 20 + addr.length * 11, `GSTIN: ${legal.gstin || "-"}   FSSAI: ${legal.fssai || "-"}`);
  doc.text(right, M, "PROFORMA INVOICE", { size: 13, bold: true, align: "right" });
  doc.text(right, M + 18, `Reference: ${q.number}`, { align: "right" });
  doc.text(right, M + 30, `Date: ${(q.sentAt ?? q.createdAt).toLocaleDateString("en-IN")}`, { align: "right" });
  if (q.validUntil) doc.text(right, M + 42, `Valid until: ${q.validUntil.toLocaleDateString("en-IN")}`, { align: "right" });
  doc.text(right, M + 54, `Place of supply: ${b.state}`, { align: "right" });
  doc.line(M, M + 70, right, M + 70, 1.2);

  let y = M + 80;
  doc.text(M, y, "BILL TO", { size: 7.5, bold: true, gray: true });
  [b.businessName, `${b.line1}${b.line2 ? `, ${b.line2}` : ""}`, `${b.city}, ${b.state} ${b.pincode}`, `GSTIN: ${b.gstin}`]
    .forEach((t, i) => doc.text(M, y + 12 + i * 12, fit(t, 400, 9, i === 0), { bold: i === 0 }));
  y += 70;

  const cols = [{ h: "Item", x: M }, { h: "HSN", x: 230 }, { h: "Qty", x: 300, r: true }, { h: "Rate", x: 365, r: true }, { h: "Taxable", x: 430, r: true }, { h: intra ? "CGST+SGST" : "IGST", x: 495, r: true }, { h: "Amount", x: right, r: true }];
  const head = () => {
    doc.line(M, y, right, y, 0.8);
    cols.forEach((c) => doc.text(c.x, y + 4, c.h.toUpperCase(), { size: 7.5, bold: true, align: c.r ? "right" : "left" }));
    y += 16;
    doc.line(M, y, right, y, 0.8);
    y += 4;
  };
  head();
  let taxable = 0, tax = 0;
  for (const i of q.items) {
    if (y > A4.h - 170) { doc.addPage(); y = M; head(); }
    const gross = i.unitPaise! * i.qty;
    const s = split(gross, i.variant.product.gstRatePct);
    taxable += s.taxable; tax += s.tax;
    doc.text(M, y, fit(i.variant.product.name, 185, 8.5), { size: 8.5 });
    doc.text(M, y + 10, fit(`${i.variant.label} · ${i.variant.sku} · GST ${i.variant.product.gstRatePct}%`, 185, 7), { size: 7, gray: true });
    doc.text(230, y, i.variant.product.hsnCode, { size: 8.5 });
    [String(i.qty), r2(i.unitPaise!), r2(s.taxable), r2(s.tax), r2(gross)].forEach((v, k) => doc.text(cols[k + 2].x, y, v, { size: 8.5, align: "right" }));
    y += 22;
    doc.line(M, y - 3, right, y - 3, 0.3);
  }
  if (q.freightPaise) {
    const s = split(q.freightPaise, settings.shippingGstPct);
    taxable += s.taxable; tax += s.tax;
    doc.text(M, y, "Freight", { size: 8.5 });
    [r2(s.taxable), r2(s.tax), r2(q.freightPaise)].forEach((v, k) => doc.text(cols[k + 4].x, y, v, { size: 8.5, align: "right" }));
    y += 16;
  }
  y += 6;
  const rows: [string, string, boolean?][] = [
    ["Taxable value", r2(taxable)],
    ...(intra ? [["CGST", r2(Math.floor(tax / 2))], ["SGST", r2(tax - Math.floor(tax / 2))]] as [string, string][] : [["IGST", r2(tax)] as [string, string]]),
    ["Total", r2(taxable + tax), true],
  ];
  for (const [label, value, bold] of rows) {
    if (bold) { y += 4; doc.line(360, y - 3, right, y - 3, 1); }
    doc.text(360, y + 1, label, { size: bold ? 10 : 9, bold });
    doc.text(right, y + 1, value, { size: bold ? 10 : 9, bold, align: "right" });
    y += bold ? 16 : 13;
  }
  if (q.salesNote) wrap(`Note: ${q.salesNote}`, right - M, 8.5, 4).forEach((l, i) => doc.text(M, y + 14 + i * 11, l, { size: 8.5 }));
  doc.text(M, A4.h - M - 20, "This is a proforma invoice for your purchase order or advance payment. It is not a tax invoice;", { size: 7, gray: true });
  doc.text(M, A4.h - M - 11, "the tax invoice is issued when the order is dispatched. Prices include GST.", { size: 7, gray: true });
  return doc.toBuffer();
}
