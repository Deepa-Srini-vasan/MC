import { PdfDoc, A4, fit, wrap } from "@/lib/core/pdf";
import { rupees } from "@/lib/core/money";
import { orderTaxLines } from "@/lib/finance/tax";
import { getSettings } from "@/lib/core/settings";
import { parseOffersApplied } from "@/lib/marketing/offers";
import { getStoreContent, getStoreLegal, LEGAL_ENTITY } from "@/lib/content/storeContent";
import type { InvoiceOrder } from "@/lib/orders/invoiceOrder";
import { paymentStatusLabel } from "@/lib/orders/paymentStatus";

/**
 * The tax invoice as a PDF (same figures as the printable page, src/app/invoice/[number]/page.tsx): downloadable
 * from the invoice page and attached to the order-confirmed email.
 */
const r2 = (p: number) => rupees(p, { decimals: true });
const M = 36; // page margin

export async function invoicePdf(order: InvoiceOrder): Promise<Buffer> {
  return invoicesPdf([order]);
}

/** Several invoices in one PDF, each starting on a new page (Orders → tick orders → Print invoices, QA-132). */
export async function invoicesPdf(orders: InvoiceOrder[]): Promise<Buffer> {
  const ctx = await Promise.all([getSettings(), getStoreLegal(), getStoreContent()]);
  const doc = new PdfDoc();
  orders.forEach((o, i) => {
    if (i > 0) doc.addPage();
    drawInvoice(doc, o, ctx);
  });
  return doc.toBuffer();
}

type Ctx = [Awaited<ReturnType<typeof getSettings>>, Awaited<ReturnType<typeof getStoreLegal>>, Awaited<ReturnType<typeof getStoreContent>>];

function drawInvoice(doc: PdfDoc, order: InvoiceOrder, [settings, legal, store]: Ctx) {
  const { intra, lines, totals } = orderTaxLines(order, settings.shippingGstPct);
  const right = A4.w - M;

  // Header
  doc.text(M, M, LEGAL_ENTITY, { size: 14, bold: true });
  const addr = wrap(store.address, 330, 9, 2);
  addr.forEach((l, i) => doc.text(M, M + 18 + i * 11, l));
  doc.text(M, M + 20 + addr.length * 11, `GSTIN: ${legal.gstin || "[to be added]"}   FSSAI: ${legal.fssai || "[to be added]"}`);
  doc.text(right, M, "TAX INVOICE", { size: 13, bold: true, align: "right" });
  doc.text(right, M + 18, `Invoice no: ${order.number}`, { align: "right" });
  doc.text(right, M + 30, `Date: ${order.createdAt.toLocaleDateString("en-IN")}`, { align: "right" });
  doc.text(right, M + 42, `Place of supply: ${order.shipState}`, { align: "right" });
  doc.line(M, M + 58, right, M + 58, 1.2);

  // Parties
  let y = M + 68;
  doc.text(M, y, "BILL / SHIP TO", { size: 7.5, bold: true, gray: true });
  doc.text(330, y, "PAYMENT", { size: 7.5, bold: true, gray: true });
  const billTo = [
    ...(order.business && order.business.businessName !== order.shipName ? [order.business.businessName] : []),
    order.shipName,
    `${order.shipLine1}${order.shipLine2 ? `, ${order.shipLine2}` : ""}`,
    `${order.shipCity}, ${order.shipState} ${order.shipPincode}`,
    `Phone: ${order.shipPhone}`,
    ...(order.gstin ? [`GSTIN: ${order.gstin}`] : []),
  ];
  const pay = [
    `${order.paymentMethod === "COD" ? "Cash on delivery" : order.paymentMethod === "WALLET" ? "Store wallet" : "Online"} · ${paymentStatusLabel(order.paymentStatus)}`,
    ...(order.paymentRef ? [order.paymentRef] : []),
    ...(order.poNumber ? [`Buyer PO: ${order.poNumber}`] : []),
    ...(order.dueDate ? [`Payment due: ${order.dueDate.toLocaleDateString("en-IN")}`] : []),
    ...(order.ewayBillNo ? [`E-way bill: ${order.ewayBillNo}`] : []),
    ...(order.irn ? [`IRN: ${order.irn}`] : []),
  ];
  billTo.forEach((t, i) => doc.text(M, y + 12 + i * 12, fit(t, 280, 9, i === 0), { bold: i === 0 }));
  pay.forEach((t, i) => doc.text(330, y + 12 + i * 12, fit(t, right - 330, 9)));
  y += 18 + Math.max(billTo.length, pay.length) * 12;

  // Item table
  const cols = intra
    ? [{ h: "Item", x: M, w: 170 }, { h: "HSN", x: 210, w: 45 }, { h: "Qty", x: 285, r: true }, { h: "Taxable", x: 345, r: true }, { h: "GST%", x: 380, r: true }, { h: "CGST", x: 430, r: true }, { h: "SGST", x: 480, r: true }, { h: "Total", x: right, r: true }]
    : [{ h: "Item", x: M, w: 170 }, { h: "HSN", x: 210, w: 45 }, { h: "Qty", x: 285, r: true }, { h: "Taxable", x: 360, r: true }, { h: "GST%", x: 400, r: true }, { h: "IGST", x: 470, r: true }, { h: "Total", x: right, r: true }];
  const head = () => {
    doc.line(M, y, right, y, 0.8);
    cols.forEach((c) => doc.text(c.x, y + 4, c.h.toUpperCase(), { size: 7.5, bold: true, align: c.r ? "right" : "left" }));
    y += 16;
    doc.line(M, y, right, y, 0.8);
    y += 4;
  };
  head();
  for (const l of lines) {
    if (y > A4.h - 170) {
      doc.addPage();
      y = M;
      head();
    }
    const values = intra
      ? [String(l.qty), r2(l.taxable), `${l.rate}%`, r2(l.cgst), r2(l.sgst), r2(l.gross)]
      : [String(l.qty), r2(l.taxable), `${l.rate}%`, r2(l.igst), r2(l.gross)];
    doc.text(M, y, fit(l.description, 170, 8.5), { size: 8.5 });
    if (l.variantLabel || l.batches) doc.text(M, y + 10, fit([l.variantLabel, l.sku, l.batches && `Batch ${l.batches}`].filter(Boolean).join(" · "), 170, 7), { size: 7, gray: true });
    doc.text(210, y, l.hsn, { size: 8.5 });
    cols.slice(2).forEach((c, i) => doc.text(c.x, y, values[i], { size: 8.5, align: "right" }));
    y += l.variantLabel || l.batches ? 22 : 14;
    doc.line(M, y - 3, right, y - 3, 0.3);
  }

  // Totals
  y += 6;
  const otherDiscount = order.discountPaise - order.offerDiscountPaise;
  const rows: [string, string, boolean?][] = [
    ...parseOffersApplied(order.offersApplied).filter((o) => o.discountPaise > 0).map((o): [string, string] => [o.type === "BOX" ? `Box saving: ${o.label}` : `Offer: ${o.label}`, `-${r2(o.discountPaise)}`]),
    ...(otherDiscount > 0 ? [[`Discount${order.couponCode ? ` (${order.couponCode})` : ""}`, `-${r2(otherDiscount)}`] as [string, string]] : []),
    ...(order.pointsValuePaise > 0 ? [["Loyalty points redeemed", `-${r2(order.pointsValuePaise)}`] as [string, string]] : []),
    ...(intra ? [["CGST", r2(totals.cgst)], ["SGST", r2(totals.sgst)]] as [string, string][] : [["IGST", r2(totals.igst)] as [string, string]]),
    ["Grand total", r2(order.totalPaise), true],
    ...(order.walletPaise > 0 ? [["Paid from store wallet", `-${r2(order.walletPaise)}`] as [string, string]] : []),
  ];
  for (const [label, value, bold] of rows) {
    if (bold) {
      y += 4;
      doc.line(360, y - 3, right, y - 3, 1);
    }
    doc.text(360, y + 1, fit(label, 140, bold ? 10 : 9, bold), { size: bold ? 10 : 9, bold });
    doc.text(right, y + 1, value, { size: bold ? 10 : 9, bold, align: "right" });
    y += bold ? 16 : 13;
  }

  // Signature and footer
  y = Math.max(y + 30, A4.h - 140);
  doc.text(right, y, `For ${LEGAL_ENTITY}`, { align: "right" });
  doc.line(right - 150, y + 44, right, y + 44, 0.6);
  doc.text(right, y + 48, "Authorised signatory", { size: 7.5, align: "right" });
  doc.text(M, A4.h - M - 20, "This is a computer-generated invoice. Prices are inclusive of GST. Goods once sold are returnable only if damaged,", { size: 7, gray: true });
  doc.text(M, A4.h - M - 11, "wrong or expired on delivery and reported within 48 hours.", { size: 7, gray: true });
}
