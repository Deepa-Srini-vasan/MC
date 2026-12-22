import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { homeState } from "@/lib/finance/tax";
import { lowStockVariants } from "@/lib/inventory/stockAlerts";

/**
 * Suppliers, purchase orders, receiving and supplier payables.
 *
 * Money is in paise (integers). Line unit costs are EXCLUDING GST. GST is worked out per line
 * (rounded to the paisa), and freight is added as entered (treated as the final freight amount).
 *
 * Batch cost: a batch received against a PO gets costPaise = the line's unit cost EXCLUDING GST.
 * That matches the profit report, which compares ex-GST revenue with batch cost (the store is GST
 * registered, so GST paid to suppliers is claimed back as input tax credit). Freight is not spread
 * into batch cost.
 */

type Tx = Prisma.TransactionClient;

export const PO_STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draft",
  SENT: "Sent",
  PARTLY_RECEIVED: "Partly received",
  RECEIVED: "Received",
  CLOSED: "Closed",
  CANCELLED: "Cancelled",
};
export const PO_STATUSES = Object.keys(PO_STATUS_LABEL);
/** Sent to the supplier and still expecting goods. */
export const OPEN_PO_STATUSES = ["SENT", "PARTLY_RECEIVED"];
export const PO_STATUS_PILL: Record<string, string> = {
  DRAFT: "bg-line text-ink-soft",
  SENT: "bg-grain-100 text-grain-700",
  PARTLY_RECEIVED: "bg-grain-100 text-grain-700",
  RECEIVED: "bg-leaf-100 text-leaf-800",
  CLOSED: "bg-leaf-50 text-ink-soft",
  CANCELLED: "bg-red-50 text-red-800",
};

export const PAYMENT_METHODS: Record<string, string> = { NEFT: "NEFT / IMPS", RTGS: "RTGS", UPI: "UPI", CHEQUE: "Cheque", CASH: "Cash" };
export const PO_UNITS = ["units", "kg", "g", "litre", "rolls", "boxes", "bags", "pieces"];
export const GST_RATES = [0, 5, 12, 18, 28];
export const BATCH_RE = /^[A-Z0-9][A-Z0-9 /._-]{0,39}$/;
export const MAX_LINES = 100;
export const MAX_PAISE = 10_000_000_00; // ₹1 crore: sanity limit for one line / payment

/** Supplier payments and bank details are for admins and managers only. */
export const canHandleSupplierMoney = (role: string) => role === "ADMIN" || role === "MANAGER";

/* ---------------- Money ---------------- */

/** "1,234.50" / "1234.5" → paise. "" → null. Anything else (negative, 3 decimals, text) → undefined. */
export function parseRupees(raw: unknown): number | null | undefined {
  const s = String(raw ?? "").replace(/[,₹\s]/g, "");
  if (!s) return null;
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return undefined;
  const [r, p = ""] = s.split(".");
  return Number(r) * 100 + Number((p + "00").slice(0, 2));
}

/** Paise → "1234.50" for an input box. */
export const toRupeeInput = (p: number | null | undefined) => (p == null ? "" : (p / 100).toFixed(2));

export function lineAmounts(qty: number, unitCostPaise: number, gstRatePct: number) {
  const taxable = qty * unitCostPaise;
  const tax = Math.round((taxable * gstRatePct) / 100);
  return { taxable, tax, total: taxable + tax };
}

type LineLike = { qty: number; receivedQty?: number; unitCostPaise: number; gstRatePct: number };

export function poTotals(lines: LineLike[], freightPaise: number) {
  let subtotal = 0;
  let tax = 0;
  for (const l of lines) {
    const a = lineAmounts(l.qty, l.unitCostPaise, l.gstRatePct);
    subtotal += a.taxable;
    tax += a.tax;
  }
  return { subtotalPaise: subtotal, taxPaise: tax, freightPaise, totalPaise: subtotal + tax + freightPaise };
}

/** Intra-state supply (CGST + SGST) when the supplier is in the store's state, else IGST. */
export const isIntraStateSupplier = (state: string | null | undefined) => !!state && state.trim().toLowerCase() === homeState().toLowerCase();

export function splitGst(taxPaise: number, intra: boolean) {
  if (!intra) return { cgst: 0, sgst: 0, igst: taxPaise };
  const cgst = Math.floor(taxPaise / 2);
  return { cgst, sgst: taxPaise - cgst, igst: 0 };
}

/** Value of goods received so far (incl. GST), plus freight once anything has arrived. This is what we owe. */
export function billedPaise(po: { freightPaise: number; items: LineLike[] }) {
  let total = 0;
  let any = false;
  for (const i of po.items) {
    const r = i.receivedQty ?? 0;
    if (r > 0) any = true;
    total += lineAmounts(r, i.unitCostPaise, i.gstRatePct).total;
  }
  return total + (any ? po.freightPaise : 0);
}

/* ---------------- Dates (IST) ---------------- */

const IST_MS = 330 * 60_000;
/** Today as "YYYY-MM-DD" in India time. */
export const todayIst = () => new Date(Date.now() + IST_MS).toISOString().slice(0, 10);
/** "YYYY-MM-DD" → that day's midnight in India. "" → null, invalid → undefined. */
export function istDate(raw: unknown): Date | null | undefined {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
  const d = new Date(`${s}T00:00:00+05:30`);
  return isNaN(+d) ? undefined : d;
}
/** Date → "YYYY-MM-DD" in India time (for date inputs). */
export const istInput = (d: Date | null | undefined) => (d ? new Date(+d + IST_MS).toISOString().slice(0, 10) : "");
export const addDays = (d: Date, days: number) => new Date(+d + days * 86_400_000);
export const fmtDay = (d: Date | null | undefined) =>
  d ? d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }) : "—";
/** Start of today in India time. */
export const startOfTodayIst = () => istDate(todayIst())!;

/* ---------------- Numbering ---------------- */

/** PO-10001, PO-10002… Runs inside the caller's transaction so two drafts never share a number. */
export async function nextPoNumber(tx: Tx) {
  const row = await tx.setting.findUnique({ where: { key: "poSeq" } });
  const n = (row ? Number(row.value) : 10000) + 1;
  await tx.setting.upsert({ where: { key: "poSeq" }, update: { value: String(n) }, create: { key: "poSeq", value: String(n) } });
  return `PO-${n}`;
}

/* ---------------- Amount in words (Indian system) ---------------- */

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function below100(n: number) {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ""}`;
}
function below1000(n: number) {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", r ? below100(r) : ""].filter(Boolean).join(" ");
}
/** Whole number in words using crore / lakh / thousand. */
export function indianWords(n: number): string {
  if (n === 0) return "Zero";
  const parts: string[] = [];
  const crore = Math.floor(n / 1_00_00_000);
  n %= 1_00_00_000;
  if (crore) parts.push(`${indianWords(crore)} Crore`);
  const lakh = Math.floor(n / 1_00_000);
  n %= 1_00_000;
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  if (thousand) parts.push(`${below100(thousand)} Thousand`);
  if (n) parts.push(below1000(n));
  return parts.join(" ");
}
/** 123456789 paise → "Rupees Twelve Lakh Thirty-Four Thousand Five Hundred Sixty-Seven and Eighty-Nine Paise Only". */
export function rupeesInWords(paise: number) {
  const r = Math.floor(Math.abs(paise) / 100);
  const p = Math.abs(paise) % 100;
  return `Rupees ${indianWords(r)}${p ? ` and ${below100(p)} Paise` : ""} Only`;
}

/* ---------------- Queries ---------------- */

const balanceSelect = {
  id: true, supplierId: true, status: true, freightPaise: true, paidPaise: true, dueDate: true, totalPaise: true,
  items: { select: { qty: true, receivedQty: true, unitCostPaise: true, gstRatePct: true } },
} satisfies Prisma.PurchaseOrderSelect;

export type SupplierBalance = { billed: number; paid: number; owed: number; overdue: number; openPOs: number; openValue: number };

/** Per supplier: billed (goods received incl. GST + freight), paid, owed, overdue, open POs. */
export async function supplierBalances(supplierIds?: string[]): Promise<Map<string, SupplierBalance>> {
  const where = supplierIds ? { supplierId: { in: supplierIds } } : {};
  const [pos, pays] = await Promise.all([
    db.purchaseOrder.findMany({ where: { ...where, status: { not: "CANCELLED" } }, select: balanceSelect }),
    db.supplierPayment.groupBy({ by: ["supplierId"], where, _sum: { amountPaise: true } }),
  ]);
  const today = startOfTodayIst();
  const out = new Map<string, SupplierBalance & { overduePO: number }>();
  const get = (id: string) => {
    let b = out.get(id);
    if (!b) out.set(id, (b = { billed: 0, paid: 0, owed: 0, overdue: 0, overduePO: 0, openPOs: 0, openValue: 0 }));
    return b;
  };
  for (const po of pos) {
    const b = get(po.supplierId);
    const billed = billedPaise(po);
    b.billed += billed;
    if (OPEN_PO_STATUSES.includes(po.status)) {
      b.openPOs++;
      b.openValue += po.totalPaise;
    }
    if (po.dueDate && po.dueDate < today && billed - po.paidPaise > 0) b.overduePO += billed - po.paidPaise;
  }
  for (const p of pays) get(p.supplierId).paid += p._sum.amountPaise ?? 0;
  for (const b of out.values()) {
    b.owed = b.billed - b.paid;
    // Unallocated payments also reduce what's overdue.
    b.overdue = Math.max(0, Math.min(b.owed, b.overduePO));
  }
  return out;
}

/** Units still expected per pack size on sent / partly received POs. */
export async function onOrderByVariant(variantIds?: string[]): Promise<Map<string, number>> {
  const items = await db.purchaseOrderItem.findMany({
    where: { variantId: variantIds ? { in: variantIds } : { not: null }, po: { status: { in: OPEN_PO_STATUSES } } },
    select: { variantId: true, qty: true, receivedQty: true },
  });
  const m = new Map<string, number>();
  for (const i of items) if (i.variantId) m.set(i.variantId, (m.get(i.variantId) ?? 0) + Math.max(0, i.qty - i.receivedQty));
  return m;
}

/** Latest known purchase cost (ex-GST) per pack: newest batch with a cost, else the pack's default cost. */
export async function lastCosts(): Promise<Map<string, number>> {
  const batches = await db.batch.findMany({
    where: { costPaise: { not: null } },
    orderBy: { createdAt: "desc" },
    distinct: ["variantId"],
    select: { variantId: true, costPaise: true },
  });
  return new Map(batches.map((b) => [b.variantId, b.costPaise!]));
}

export type VariantOption = {
  id: string; product: string; label: string; sku: string; hsnCode: string; gstRatePct: number; lastCostPaise: number | null; casePack: number; shelfLifeDays: number;
};

/** Pack sizes for the PO editor (active ones, plus any already on the PO). */
export async function variantOptions(includeIds: string[] = []): Promise<VariantOption[]> {
  const [variants, costs] = await Promise.all([
    db.variant.findMany({
      where: { OR: [{ isActive: true, product: { isActive: true } }, { id: { in: includeIds } }] },
      orderBy: [{ product: { name: "asc" } }, { sortOrder: "asc" }],
      include: { product: { select: { name: true, hsnCode: true, gstRatePct: true, shelfLifeDays: true } } },
    }),
    lastCosts(),
  ]);
  return variants.map((v) => ({
    id: v.id, product: v.product.name, label: v.label, sku: v.sku, hsnCode: v.product.hsnCode, gstRatePct: v.product.gstRatePct,
    lastCostPaise: costs.get(v.id) ?? v.costPaise ?? null, casePack: Math.max(1, v.casePack), shelfLifeDays: v.product.shelfLifeDays,
  }));
}

export type ReorderSuggestion = { variantId: string; stock: number; lowStockAt: number; onOrder: number; qty: number };

/**
 * Packs at or below their low-stock level. Suggested quantity brings stock (counting what's
 * already on order) up to twice the alert level, rounded up to whole cases.
 */
export async function reorderSuggestions(): Promise<ReorderSuggestion[]> {
  const low = await lowStockVariants();
  if (!low.length) return [];
  const ids = low.map((l) => l.variantId);
  const [onOrder, packs] = await Promise.all([
    onOrderByVariant(ids),
    db.variant.findMany({ where: { id: { in: ids } }, select: { id: true, casePack: true } }),
  ]);
  const casePack = new Map(packs.map((p) => [p.id, Math.max(1, p.casePack)]));
  const out: ReorderSuggestion[] = [];
  for (const l of low) {
    const oo = onOrder.get(l.variantId) ?? 0;
    const cp = casePack.get(l.variantId) ?? 1;
    const target = Math.max(2 * l.lowStockAt, cp);
    const need = target - l.stock - oo;
    if (need <= 0) continue;
    out.push({ variantId: l.variantId, stock: l.stock, lowStockAt: l.lowStockAt, onOrder: oo, qty: Math.ceil(need / cp) * cp });
  }
  return out;
}

/* ---------------- Receipts (from the activity log) ---------------- */

export const RECEIPT_ACTION = "received delivery";
/** Receipt log rows start "Value ₹1,234.50 · …" so reports can total what arrived. */
export const receiptDetailPrefix = (paise: number) => `Value ₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export function receiptValueFromDetail(detail: string | null) {
  const m = /^Value ₹([\d,]+\.\d{2})/.exec(detail ?? "");
  return m ? parseRupees(m[1]) ?? 0 : 0;
}

/** When each PO last had goods received (from the activity log). */
export async function lastReceivedAt(poIds: string[]) {
  if (!poIds.length) return new Map<string, Date>();
  const rows = await db.activityLog.groupBy({ by: ["targetId"], where: { area: "purchasing", action: RECEIPT_ACTION, targetId: { in: poIds } }, _max: { createdAt: true } });
  return new Map(rows.filter((r) => r.targetId && r._max.createdAt).map((r) => [r.targetId!, r._max.createdAt!]));
}

/* ---------------- Supplier statement ---------------- */

export type StatementRow = { date: Date; kind: "BILL" | "PAYMENT"; ref: string; detail: string; debit: number; credit: number; balance: number; poId: string | null };

/**
 * Supplier statement: a bill line per PO for the value of goods received (dated by the supplier's
 * invoice date, else the last delivery), a credit line per payment, and the running balance we owe.
 */
export async function supplierStatement(supplierId: string): Promise<StatementRow[]> {
  const [pos, pays] = await Promise.all([
    db.purchaseOrder.findMany({ where: { supplierId, status: { not: "CANCELLED" } }, select: { ...balanceSelect, number: true, invoiceNo: true, invoiceDate: true, updatedAt: true } }),
    db.supplierPayment.findMany({ where: { supplierId }, include: { po: { select: { number: true } } } }),
  ]);
  const received = await lastReceivedAt(pos.map((p) => p.id));
  const rows: Omit<StatementRow, "balance">[] = [];
  for (const po of pos) {
    const billed = billedPaise(po);
    if (billed <= 0) continue;
    const full = po.items.every((i) => i.receivedQty >= i.qty);
    rows.push({
      date: po.invoiceDate ?? received.get(po.id) ?? po.updatedAt,
      kind: "BILL",
      ref: po.number,
      detail: [po.invoiceNo ? `Invoice ${po.invoiceNo}` : "Goods received (no invoice entered yet)", full ? "" : "part delivery"].filter(Boolean).join(" · "),
      debit: billed,
      credit: 0,
      poId: po.id,
    });
  }
  for (const p of pays) {
    rows.push({
      date: p.paidAt,
      kind: "PAYMENT",
      ref: p.reference,
      detail: `${PAYMENT_METHODS[p.method] ?? p.method}${p.po ? ` · against ${p.po.number}` : " · on account"}`,
      debit: 0,
      credit: p.amountPaise,
      poId: p.poId,
    });
  }
  rows.sort((a, b) => +a.date - +b.date || (a.kind === b.kind ? 0 : a.kind === "BILL" ? -1 : 1));
  let bal = 0;
  return rows.map((r) => ({ ...r, balance: (bal += r.debit - r.credit) }));
}

/* ---------------- Purchasing dashboard ---------------- */

export async function purchasingStats() {
  const now = new Date();
  const today = startOfTodayIst();
  const weekEnd = addDays(today, 7);
  const monthStart = istDate(`${todayIst().slice(0, 7)}-01`)!;
  const [balances, dueSoon, receipts] = await Promise.all([
    supplierBalances(),
    db.purchaseOrder.findMany({ where: { status: { in: OPEN_PO_STATUSES }, expectedAt: { lt: weekEnd } }, select: { expectedAt: true } }),
    db.activityLog.findMany({ where: { area: "purchasing", action: RECEIPT_ACTION, createdAt: { gte: monthStart } }, select: { detail: true } }),
  ]);
  let owed = 0;
  let overdue = 0;
  for (const b of balances.values()) {
    owed += Math.max(0, b.owed);
    overdue += b.overdue;
  }
  return {
    owed,
    overdue,
    dueThisWeek: dueSoon.length,
    lateDeliveries: dueSoon.filter((p) => p.expectedAt! < today).length,
    receivedThisMonth: receipts.reduce((s, r) => s + receiptValueFromDetail(r.detail), 0),
    monthLabel: now.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", month: "long" }),
  };
}

/* ---------------- WhatsApp text ---------------- */

export function poWhatsAppText(po: {
  number: string; expectedAt: Date | null; notes: string | null; freightPaise: number; totalPaise: number;
  supplier: { name: string; contactName: string | null };
  items: { description: string; unit: string; qty: number; unitCostPaise: number; gstRatePct: number }[];
}, deliverTo: string) {
  const r2 = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const lines = [
    `Hello ${po.supplier.contactName || po.supplier.name},`,
    `Purchase order ${po.number} from MM Nutri Foodzee Pvt Ltd.`,
    po.expectedAt ? `Please deliver by ${fmtDay(po.expectedAt)}.` : "",
    "",
    ...po.items.map((i, n) => `${n + 1}. ${i.description}: ${i.qty.toLocaleString("en-IN")} ${i.unit} @ ${r2(i.unitCostPaise)} + ${i.gstRatePct}% GST`),
    po.freightPaise ? `Freight: ${r2(po.freightPaise)}` : "",
    `Order total: ${r2(po.totalPaise)} (incl. GST)`,
    po.notes ? `\nNote: ${po.notes}` : "",
    "",
    `Deliver to: ${deliverTo}`,
    `Please quote ${po.number} on your invoice and delivery challan, and confirm the delivery date.`,
  ];
  return lines.filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n").trim();
}
