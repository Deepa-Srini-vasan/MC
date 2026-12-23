import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { orderTaxLines, type TaxLine } from "@/lib/finance/tax";

/**
 * GST credit notes (section 34 of the CGST Act): issued against an order's tax invoice when money
 * goes back to the customer (refund, return, cancellation) or the price is corrected afterwards.
 *
 * The invoice number is the order number (see src/app/invoice/[number]/page.tsx), so a credit
 * note points at its order. Credit notes have their own series per Indian financial year:
 * CN/2026-27/0001, CN/2026-27/0002… (15 characters, within GST's 16-character limit).
 *
 * The tax maths mirrors the invoice exactly: every credit note line is a share of one invoice line
 * from orderTaxLines (the same per-line amounts after offers, coupons and points). Shares are worked
 * out cumulatively, so crediting a whole line, in one go or in several parts, gives back exactly
 * that line's taxable value, CGST/SGST or IGST, to the paisa.
 */

export const CN_REASONS = ["RETURN", "REFUND", "CANCELLATION", "PRICE_ADJUSTMENT"] as const;
export type CnReason = (typeof CN_REASONS)[number];
export const CN_REASON_LABEL: Record<string, string> = {
  RETURN: "Goods returned",
  REFUND: "Refund",
  CANCELLATION: "Order cancelled",
  PRICE_ADJUSTMENT: "Price adjustment",
};

/** Invoice lines that are charges, not goods (shipping/COD and gift wrap, see src/lib/finance/tax.ts). */
export const CHARGE_KEYS = ["shipping", "giftwrap"];

/** One credit note line as stored in CreditNote.lines (JSON). All amounts in paise. */
export type CreditLine = {
  /** The invoice line it reduces: an OrderItem id, "shipping" or "giftwrap". */
  key: string;
  description: string;
  hsn: string;
  gstRatePct: number;
  /** Units taken back (0 for a value-only credit such as a part refund or price adjustment). */
  qty: number;
  grossPaise: number;
  taxablePaise: number;
  taxPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
};

export type InvoiceLine = Pick<TaxLine, "key" | "description" | "variantLabel" | "hsn" | "rate" | "qty" | "gross" | "tax">;

export type CreditRequest = {
  /** Goods taken back: invoice line key (OrderItem id) and quantity. */
  items?: { key: string; qty: number }[];
  /**
   * Amount to credit, GST included. Alone: spread over what's left on every invoice line in proportion.
   * With items: the credit for those items, scaled down to this amount when it is less.
   */
  amountPaise?: number;
  /** Also credit what's left of the shipping/COD and gift-wrap lines (default: yes for amount-only, no for items). */
  includeShipping?: boolean;
  /** Credit less than asked when less is left, instead of refusing. */
  capToRemaining?: boolean;
  /**
   * With items and an amount above what those items come to (a refund policy can give back more
   * than the items' share of the invoice): spread the excess over the rest of the invoice too, so the
   * credit note always matches the money refunded.
   */
  spreadExcess?: boolean;
};

export class CreditNoteError extends Error {}

/** Parses CreditNote.lines, tolerating older/partial shapes. */
export function parseCreditLines(json: string | null | undefined): CreditLine[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json || "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const n = (v: unknown) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
  return raw.map((r: Record<string, unknown>) => {
    const taxable = n(r.taxablePaise);
    const tax = n(r.taxPaise);
    const igst = n(r.igstPaise);
    const cgst = n(r.cgstPaise);
    return {
      key: String(r.key ?? ""),
      description: String(r.description ?? ""),
      hsn: String(r.hsn ?? ""),
      gstRatePct: n(r.gstRatePct),
      qty: n(r.qty),
      grossPaise: r.grossPaise != null ? n(r.grossPaise) : taxable + tax,
      taxablePaise: taxable,
      taxPaise: tax,
      cgstPaise: cgst,
      sgstPaise: r.sgstPaise != null ? n(r.sgstPaise) : cgst ? tax - cgst : 0,
      igstPaise: igst,
    };
  });
}

/**
 * Splits `total` over `weights` in proportion (largest remainder), so the parts add up exactly.
 * With total <= sum(weights) no part exceeds its weight.
 */
export function apportion(total: number, weights: number[]): number[] {
  const W = weights.reduce((s, w) => s + Math.max(0, w), 0);
  if (W <= 0 || total <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (total * Math.max(0, w)) / W);
  const parts = exact.map(Math.floor);
  let left = total - parts.reduce((s, p) => s + p, 0);
  const order = exact.map((e, i) => ({ i, f: e - Math.floor(e) })).sort((a, b) => b.f - a.f || a.i - b.i);
  for (let k = 0; left > 0 && k < order.length; k++) {
    if (weights[order[k].i] > 0) { parts[order[k].i]++; left--; }
  }
  return parts;
}

/**
 * The pure tax maths: credit note lines for a request, given the invoice lines and every earlier
 * credit note line on the same invoice. Integer paise throughout.
 */
export function computeCreditLines(
  invoice: { intra: boolean; lines: InvoiceLine[] },
  previous: CreditLine[],
  req: CreditRequest,
): { lines: CreditLine[]; totalPaise: number; taxPaise: number } {
  const done = new Map<string, { gross: number; tax: number; cgst: number; qty: number }>();
  for (const p of previous) {
    const d = done.get(p.key) ?? { gross: 0, tax: 0, cgst: 0, qty: 0 };
    d.gross += p.grossPaise; d.tax += p.taxPaise; d.cgst += p.cgstPaise; d.qty += p.qty;
    done.set(p.key, d);
  }
  const lines = invoice.lines;
  const prev = (l: InvoiceLine) => done.get(l.key) ?? { gross: 0, tax: 0, cgst: 0, qty: 0 };
  const remaining = lines.map((l) => Math.max(0, l.gross - prev(l).gross));
  const isCharge = (l: InvoiceLine) => CHARGE_KEYS.includes(l.key);
  const want = lines.map(() => 0);
  const qtyBack = lines.map(() => 0);
  const hasItems = !!req.items?.length;
  const includeShipping = req.includeShipping ?? !hasItems;

  if (hasItems) {
    for (const it of req.items!) {
      const idx = lines.findIndex((l) => l.key === it.key && !isCharge(l));
      if (idx < 0) throw new CreditNoteError("An item isn't on this invoice");
      if (!Number.isInteger(it.qty) || it.qty <= 0) throw new CreditNoteError("Quantities must be whole numbers above zero");
      const l = lines[idx];
      const before = prev(l).qty + qtyBack[idx];
      if (before + it.qty > l.qty) {
        if (!req.capToRemaining) throw new CreditNoteError(`Only ${Math.max(0, l.qty - before)} of ${l.description} ${l.variantLabel} can still be credited`);
        it.qty = Math.max(0, l.qty - before);
        if (!it.qty) continue;
      }
      // Cumulative share of the line's amount, so all units together give back exactly the line.
      const share = (q: number) => Math.round((l.gross * q) / l.qty);
      const g = share(before + it.qty) - share(before);
      want[idx] += g;
      qtyBack[idx] += it.qty;
    }
    for (let i = 0; i < lines.length; i++) want[i] = Math.min(want[i], remaining[i]);
    if (includeShipping) lines.forEach((l, i) => { if (isCharge(l)) want[i] = remaining[i]; });
    const sum = want.reduce((s, w) => s + w, 0);
    if (req.amountPaise != null) {
      if (!Number.isInteger(req.amountPaise) || req.amountPaise <= 0) throw new CreditNoteError("Enter the amount to credit");
      if (req.amountPaise < sum) {
        const scaled = apportion(req.amountPaise, want);
        for (let i = 0; i < want.length; i++) want[i] = scaled[i];
      } else if (req.amountPaise > sum && req.spreadExcess) {
        const room = lines.map((_, i) => Math.max(0, remaining[i] - want[i]));
        const extra = apportion(Math.min(req.amountPaise - sum, room.reduce((t, r) => t + r, 0)), room);
        for (let i = 0; i < want.length; i++) want[i] += extra[i];
      } else if (req.amountPaise > sum && !req.capToRemaining) {
        throw new CreditNoteError(`Those items come to ${(sum / 100).toFixed(2)} at most; the amount can't be more`);
      }
    }
  } else if (req.amountPaise != null) {
    if (!Number.isInteger(req.amountPaise) || req.amountPaise <= 0) throw new CreditNoteError("Enter the amount to credit");
    const weights = lines.map((l, i) => (includeShipping || !isCharge(l) ? remaining[i] : 0));
    const avail = weights.reduce((s, w) => s + w, 0);
    let amount = req.amountPaise;
    if (amount > avail) {
      if (!req.capToRemaining) throw new CreditNoteError(`Only ${(avail / 100).toFixed(2)} is left to credit on this invoice`);
      amount = avail;
    }
    apportion(amount, weights).forEach((g, i) => { want[i] = g; });
  } else {
    lines.forEach((l, i) => { if (includeShipping || !isCharge(l)) want[i] = remaining[i]; });
  }

  const out: CreditLine[] = [];
  lines.forEach((l, i) => {
    const g = want[i];
    if (g <= 0) return;
    const p = prev(l);
    const cum = p.gross + g;
    // Tax on everything credited so far on this line, in proportion to the line's own tax.
    const cumTax = cum >= l.gross ? l.tax : Math.round((l.tax * cum) / l.gross);
    const tax = Math.min(g, Math.max(0, cumTax - p.tax));
    let cgst = 0, sgst = 0, igst = 0;
    if (invoice.intra) {
      // Same split as the invoice (CGST = half, rounded down), on the running total.
      cgst = Math.min(tax, Math.max(0, Math.floor((p.tax + tax) / 2) - p.cgst));
      sgst = tax - cgst;
    } else igst = tax;
    // A line credited in full by value also takes back its remaining units.
    const qty = qtyBack[i] || (cum >= l.gross ? Math.max(0, l.qty - p.qty) : 0);
    out.push({
      key: l.key,
      description: l.variantLabel ? `${l.description} ${l.variantLabel}` : l.description,
      hsn: l.hsn, gstRatePct: l.rate, qty,
      grossPaise: g, taxablePaise: g - tax, taxPaise: tax, cgstPaise: cgst, sgstPaise: sgst, igstPaise: igst,
    });
  });
  return { lines: out, totalPaise: out.reduce((s, l) => s + l.grossPaise, 0), taxPaise: out.reduce((s, l) => s + l.taxPaise, 0) };
}

/* ---------------- Numbering ---------------- */

/** Indian financial year (April–March) of a moment, in IST: "2026-27". */
export function financialYear(d: Date) {
  const ist = new Date(d.getTime() + 330 * 60_000);
  const y = ist.getUTCFullYear();
  const start = ist.getUTCMonth() >= 3 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

export const cnCounterKey = (fy: string) => `creditNoteSeq.${fy}`;

/**
 * Next credit note number for the financial year, inside the caller's transaction. The counter in
 * Setting is bumped with a compare-and-set, so two refunds at once never get the same number
 * (on PostgreSQL the second waits for the first's row lock, sees the new value and retries).
 */
export async function nextCreditNoteNumber(tx: Prisma.TransactionClient, at = new Date()) {
  const fy = financialYear(at);
  const key = cnCounterKey(fy);
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await tx.setting.findUnique({ where: { key } });
    if (!row) {
      await tx.setting.create({ data: { key, value: "1" } });
      return `CN/${fy}/0001`;
    }
    const n = Number(row.value) + 1;
    const res = await tx.setting.updateMany({ where: { key, value: row.value }, data: { value: String(n) } });
    if (res.count === 1) return `CN/${fy}/${String(n).padStart(4, "0")}`;
  }
  throw new CreditNoteError("Couldn't get a credit note number. Please try again.");
}

/* ---------------- Issuing ---------------- */

/** Paid-for statuses (payment received in full or in part). */
const PAID = ["PAID", "PART_PAID", "REFUND_PENDING", "REFUNDED"];

/**
 * Whether the order has a tax invoice that can be credited: anything confirmed or further along.
 * A cancelled order counts only if money was received for it (otherwise the invoice was simply
 * cancelled and there is nothing to credit).
 */
export function hasInvoice(o: { status: string; paymentStatus: string; amountPaidPaise?: number }) {
  if (["PENDING_PAYMENT", "COD_CONFIRM"].includes(o.status)) return false;
  if (o.status === "CANCELLED") return PAID.includes(o.paymentStatus) || (o.amountPaidPaise ?? 0) > 0;
  return true;
}

export type IssueInput = {
  orderId: string;
  reason: CnReason;
  returnId?: string | null;
  items?: { orderItemId: string; qty: number }[];
  amountPaise?: number;
  includeShipping?: boolean;
  /** Credit less than asked if less is left (refund hooks); manual credit notes refuse instead. */
  capToRemaining?: boolean;
  /** See CreditRequest.spreadExcess (refund hooks). */
  spreadExcess?: boolean;
  note?: string | null;
  createdBy: string;
};

/**
 * Issues a credit note inside the caller's transaction. Returns null when nothing is left to credit
 * and capToRemaining is set; throws CreditNoteError for anything the person should fix.
 */
export async function issueCreditNote(tx: Prisma.TransactionClient, i: IssueInput) {
  if (!(CN_REASONS as readonly string[]).includes(i.reason)) throw new CreditNoteError("Choose a reason");
  const order = await tx.order.findUnique({ where: { id: i.orderId }, include: { items: true, creditNotes: { select: { totalPaise: true, lines: true } } } });
  if (!order) throw new CreditNoteError("Order not found");
  if (!hasInvoice(order)) throw new CreditNoteError("This order has no tax invoice (it was never confirmed, or was cancelled before payment), so there is nothing to credit");
  const settings = await getSettings(tx);
  const inv = orderTaxLines(order, settings.shippingGstPct);
  const previous = order.creditNotes.flatMap((c) => parseCreditLines(c.lines));
  const calc = computeCreditLines(inv, previous, {
    items: i.items?.map((x) => ({ key: x.orderItemId, qty: x.qty })),
    amountPaise: i.amountPaise,
    includeShipping: i.includeShipping,
    capToRemaining: i.capToRemaining,
    spreadExcess: i.spreadExcess,
  });

  // Never more than the invoice value in all (the invoice's lines can differ from its total by a
  // paisa of rounding; trim that off the largest line).
  const creditedBefore = order.creditNotes.reduce((s, c) => s + c.totalPaise, 0);
  let over = creditedBefore + calc.totalPaise - order.totalPaise;
  if (over > 0) {
    if (!i.capToRemaining && over > calc.lines.length) throw new CreditNoteError("That would credit more than the invoice value");
    const big = [...calc.lines].sort((a, b) => b.taxablePaise - a.taxablePaise);
    for (const l of big) {
      const cut = Math.min(over, l.taxablePaise);
      l.grossPaise -= cut; l.taxablePaise -= cut; over -= cut;
      if (!over) break;
    }
    calc.lines = calc.lines.filter((l) => l.grossPaise > 0);
    calc.totalPaise = calc.lines.reduce((s, l) => s + l.grossPaise, 0);
    calc.taxPaise = calc.lines.reduce((s, l) => s + l.taxPaise, 0);
  }
  if (calc.totalPaise <= 0) {
    if (i.capToRemaining) return null;
    throw new CreditNoteError("Nothing is left to credit on this invoice");
  }
  const number = await nextCreditNoteNumber(tx);
  return tx.creditNote.create({
    data: {
      number,
      orderId: order.id,
      returnId: i.returnId ?? null,
      reason: i.reason,
      note: i.note?.trim().slice(0, 300) || null,
      totalPaise: calc.totalPaise,
      taxPaise: calc.taxPaise,
      lines: JSON.stringify(calc.lines),
      createdBy: i.createdBy,
    },
  });
}

/** What is still open to credit on an order's invoice (GST included). */
export async function creditableLeft(orderId: string) {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { items: true, creditNotes: { select: { totalPaise: true, lines: true } } } });
  if (!order || !hasInvoice(order)) return 0;
  const settings = await getSettings();
  const inv = orderTaxLines(order, settings.shippingGstPct);
  const previous = order.creditNotes.flatMap((c) => parseCreditLines(c.lines));
  const left = computeCreditLines(inv, previous, {}).totalPaise;
  return Math.max(0, Math.min(left, order.totalPaise - order.creditNotes.reduce((s, c) => s + c.totalPaise, 0)));
}

/**
 * The credit note for money refunded on an order (src/app/admin/orderActions.ts applyRefund).
 * - Paid order that was cancelled: the whole invoice is cancelled (CANCELLATION), whatever part of
 *   the money goes back now; later refunds on it find nothing left.
 * - Return with items: those items (and shipping if refunded), up to the refund amount.
 * - Anything else: the refund amount, spread over the invoice lines.
 * Skips (returns null) when the order has no invoice or nothing is left to credit.
 */
export async function issueRefundCreditNote(
  tx: Prisma.TransactionClient,
  o: { id: string; status: string; paymentStatus: string; amountPaidPaise: number },
  r: { amountPaise: number; actor: string; note: string; reason?: CnReason; returnId?: string | null; items?: { orderItemId: string; qty: number }[]; includeShipping?: boolean },
) {
  if (!hasInvoice(o)) return null;
  if (o.status === "CANCELLED") {
    return issueCreditNote(tx, { orderId: o.id, reason: "CANCELLATION", capToRemaining: true, note: r.note, createdBy: r.actor, returnId: r.returnId });
  }
  return issueCreditNote(tx, {
    orderId: o.id,
    reason: r.reason ?? (o.status === "RTO" ? "CANCELLATION" : r.items?.length ? "RETURN" : "REFUND"),
    returnId: r.returnId,
    items: r.items,
    amountPaise: r.amountPaise,
    includeShipping: r.includeShipping,
    capToRemaining: true,
    spreadExcess: true,
    note: r.note,
    createdBy: r.actor,
  });
}

/**
 * After a cancelled (or returned-to-origin) order is moved to Refunded by hand (status buttons, no
 * amount recorded): cancel whatever is still open on the invoice (CANCELLATION). Orders coming from
 * "Return requested" are left to the returns flow, which credits exactly the returned items.
 * Safe to call more than once (a second call finds nothing left).
 */
export async function creditRestOnRefunded(orderId: string, fromStatus: string, actor: string) {
  if (!["CANCELLED", "RTO"].includes(fromStatus)) return null;
  return db.$transaction(async (tx) => {
    const o = await tx.order.findUnique({ where: { id: orderId }, select: { status: true } });
    if (!o || o.status !== "REFUNDED") return null;
    return issueCreditNote(tx, { orderId, reason: "CANCELLATION", capToRemaining: true, note: "Order marked refunded", createdBy: actor });
  });
}

/* ---------------- Presentation ---------------- */

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
function below1000(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  const t = r < 20 ? ONES[r] : `${TENS[Math.floor(r / 10)]}${r % 10 ? ` ${ONES[r % 10]}` : ""}`;
  return [h ? `${ONES[h]} Hundred` : "", t].filter(Boolean).join(" ");
}
function indianWords(n: number): string {
  if (n === 0) return "Zero";
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7);
  if (crore) parts.push(`${indianWords(crore)} Crore`);
  n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thousand = Math.floor(n / 1e3); n %= 1e3;
  if (lakh) parts.push(`${below1000(lakh)} Lakh`);
  if (thousand) parts.push(`${below1000(thousand)} Thousand`);
  if (n) parts.push(below1000(n));
  return parts.join(" ");
}
/** 123456 paise → "Rupees One Thousand Two Hundred Thirty Four and Fifty Six Paise Only". */
export function rupeesInWords(paise: number) {
  const r = Math.floor(Math.abs(paise) / 100), p = Math.abs(paise) % 100;
  return `Rupees ${indianWords(r)}${p ? ` and ${below1000(p)} Paise` : ""} Only`;
}

