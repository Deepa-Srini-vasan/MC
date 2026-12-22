/** Pure rules for the B2B account statement and overdue reminders (no database). */

export type StatementOrder = {
  number: string; createdAt: Date; poNumber: string | null; status: string; totalPaise: number; dueDate: Date | null;
  /** Money received other than recorded payments (paid online at checkout), shown as a payment. */
  otherPaidPaise?: number;
  /** Money given back (refunds), shown as a debit. */
  refundedPaise?: number; refundedAt?: Date;
  /** GST credit notes against this invoice (returns, price corrections), shown as credits. */
  creditNotes?: { number: string; createdAt: Date; totalPaise: number }[];
};
export type StatementPayment = { orderNumber: string; receivedAt: Date; amountPaise: number; method: string; reference: string };

const csvCell = (v: string | number) => {
  const s = String(v);
  // Quote when needed; a leading = + - @ would run as a formula in Excel, so prefix it.
  const safe = /^[=+\-@]/.test(s) && typeof v === "string" ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const amt = (p: number) => (p / 100).toFixed(2);
const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Statement of account as CSV: invoices (debit) and payments (credit) by date, with a running balance.
 * Cancelled and refunded orders, and orders still awaiting online payment, are left out.
 */
export function statementCsv(orders: StatementOrder[], payments: StatementPayment[], business: { name: string; gstin: string }, now = new Date()) {
  const rows: { date: Date; type: string; ref: string; po: string; due: string; debit: number; credit: number; note: string }[] = [];
  for (const o of orders) {
    if (["CANCELLED", "REFUNDED", "PENDING_PAYMENT"].includes(o.status)) continue;
    rows.push({ date: o.createdAt, type: "Invoice", ref: o.number, po: o.poNumber ?? "", due: o.dueDate ? day(o.dueDate) : "", debit: o.totalPaise, credit: 0, note: "" });
    for (const c of o.creditNotes ?? []) rows.push({ date: c.createdAt, type: "Credit note", ref: o.number, po: "", due: "", debit: 0, credit: c.totalPaise, note: c.number });
  }
  for (const o of orders) {
    // Paid online and refunds count whatever the order's status (a cancelled paid order nets to zero once refunded).
    if ((o.otherPaidPaise ?? 0) > 0) rows.push({ date: o.createdAt, type: "Payment", ref: o.number, po: "", due: "", debit: 0, credit: o.otherPaidPaise!, note: "Paid online" });
    if ((o.refundedPaise ?? 0) > 0) rows.push({ date: o.refundedAt ?? o.createdAt, type: "Refund", ref: o.number, po: "", due: "", debit: o.refundedPaise!, credit: 0, note: "Refund to you" });
  }
  for (const p of payments) rows.push({ date: p.receivedAt, type: "Payment", ref: p.orderNumber, po: "", due: "", debit: 0, credit: p.amountPaise, note: `${p.method} ${p.reference}`.trim() });
  rows.sort((a, b) => +a.date - +b.date || (a.type === "Invoice" ? -1 : 1));
  let bal = 0;
  const out = [
    [`Statement of account: ${business.name}`, `GSTIN ${business.gstin}`, `As on ${day(now)}`].map(csvCell).join(","),
    ["Date", "Type", "Order", "PO number", "Due date", "Debit (Rs)", "Credit (Rs)", "Balance (Rs)", "Payment reference"].join(","),
  ];
  for (const r of rows) {
    bal += r.debit - r.credit;
    out.push([day(r.date), r.type, r.ref, r.po, r.due, r.debit ? amt(r.debit) : "", r.credit ? amt(r.credit) : "", amt(bal), r.note].map(csvCell).join(","));
  }
  out.push(["", "", "", "", "Closing balance", "", "", amt(bal), ""].map(csvCell).join(","));
  return out.join("\r\n") + "\r\n";
}

/** Overdue reminders go out at most once every `everyDays` days per order (0 = switched off). */
export function dueReminderNeeded(o: { dueDate: Date | null; balancePaise: number; dueRemindedAt: Date | null }, everyDays: number, now = new Date()) {
  if (everyDays <= 0 || !o.dueDate || o.balancePaise <= 0 || o.dueDate >= now) return false;
  return !o.dueRemindedAt || +now - +o.dueRemindedAt >= everyDays * 86_400_000;
}

/** Whole cases to reorder for a past line (rounded up, never below the minimum cases). */
export const reorderCases = (qtyUnits: number, casePack: number, minCases: number) => Math.max(minCases, Math.ceil(qtyUnits / Math.max(1, casePack)));
