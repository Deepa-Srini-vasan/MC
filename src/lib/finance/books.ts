import { cache } from "react";
import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { orderTaxLines } from "@/lib/finance/tax";
import { parseCreditLines } from "@/lib/finance/creditNotes";
import { lineAmounts, isIntraStateSupplier, splitGst } from "@/lib/inventory/purchasing";
import { reportOrderInclude, SALE_STATUSES, istDay, istStart } from "@/lib/finance/reports";
import {
  SYSTEM_ACCOUNTS, STARTER_ACCOUNTS, entry, openingDifference, type AccountRow, type Entry, type Nature, type SysKey,
} from "@/lib/finance/booksRules";

/**
 * Accounts (books): chart of accounts, automatic entries from the store's records, manual vouchers.
 * Automatic entries are worked out from the source records every time (never stored), so a corrected
 * order or a late refund shows up in the books at once and nothing can drift out of step.
 *
 * What posts automatically (dates in Indian time):
 *  - Sale invoice (order date): Dr customer / business · Cr sales, shipping, gift wrap, output GST, round off
 *  - Credit note: the reverse, for the lines on the note
 *  - Online payment captured: Dr gateway (to be settled) · Cr customer (gift card payments: Cr wallets & gift cards)
 *  - Online refund: Dr customer · Cr gateway
 *  - Gateway payout: Dr bank, gateway charges, input IGST on the charges · Cr gateway
 *  - Business payment recorded by staff: Dr bank (cash for CASH) · Cr business
 *  - COD order delivered and paid: Dr COD with courier / riders · Cr customer (paying it into the bank is a contra voucher)
 *  - Wallet: refunds to wallet, store credit given / taken back, spending, expiry; gift cards given free by staff
 *  - Purchase bill (received goods on a PO): Dr purchases, freight inward, input GST · Cr supplier
 *  - Supplier payment: Dr supplier · Cr bank (cash for CASH)
 * Everything else is a voucher (src/app/admin/booksActions.ts).
 */

export type BookAccount = AccountRow & { id: string; isActive: boolean; gstRatePct: number | null; notes: string | null };

const DAY = 86_400_000;
export const dayStart = (day: string) => istStart(day);
export const dayEnd = (day: string) => new Date(+istStart(day) + DAY - 1);

/** Creates the system accounts (and, on first use, the starter accounts). Safe to call often. */
export async function ensureAccounts() {
  const count = await db.ledgerAccount.count();
  const defs = count === 0 ? [...SYSTEM_ACCOUNTS, ...STARTER_ACCOUNTS] : SYSTEM_ACCOUNTS;
  const have = new Set((await db.ledgerAccount.findMany({ select: { code: true } })).map((a) => a.code));
  for (const a of defs) {
    if (have.has(a.code)) continue;
    await db.ledgerAccount.create({ data: { code: a.code, name: a.name, nature: a.nature, group: a.group, systemKey: a.systemKey ?? null, gstRatePct: a.gstRatePct ?? null } }).catch(() => {});
  }
}

export const loadAccounts = cache(async (): Promise<BookAccount[]> => {
  await ensureAccounts();
  const rows = await db.ledgerAccount.findMany({ orderBy: { code: "asc" } });
  const accounts = rows.map((a) => ({ id: a.id, code: a.code, name: a.name, nature: a.nature as Nature, group: a.group, openingPaise: a.openingPaise, systemKey: a.systemKey, isActive: a.isActive, gstRatePct: a.gstRatePct, notes: a.notes }));
  // Opening balances that don't add up: the difference sits in "Opening balance difference".
  const diff = openingDifference(accounts);
  return accounts.map((a) => (a.systemKey === "openingDiff" ? { ...a, openingPaise: diff } : a));
});

/** Code of a system account. */
export async function sysCodes(): Promise<Record<SysKey, string>> {
  const accounts = await loadAccounts();
  const out = {} as Record<SysKey, string>;
  for (const a of accounts) if (a.systemKey) out[a.systemKey as SysKey] = a.code;
  return out;
}

export const getBooksSetting = cache(async () => {
  const s = await db.booksSetting.findUnique({ where: { id: "books" } });
  if (s) return { startDay: istDay(s.startDate), lockDay: s.lockDate ? istDay(s.lockDate) : null, startDate: s.startDate, lockDate: s.lockDate };
  // Default: 1 April of the financial year of the first order (or this year).
  const first = await db.order.findFirst({ orderBy: { createdAt: "asc" }, select: { createdAt: true } });
  const d = istDay(first?.createdAt ?? new Date());
  const [y, m] = d.split("-").map(Number);
  const startDay = `${m >= 4 ? y : y - 1}-04-01`;
  return { startDay, lockDay: null as string | null, startDate: dayStart(startDay), lockDate: null as Date | null };
});

/** True if a voucher on this day can be added or changed (not on or before the lock date, not before the start). */
export async function dayIsOpen(day: string) {
  const s = await getBooksSetting();
  if (day < s.startDay) return `The books start on ${s.startDay}. Enter older amounts as opening balances.`;
  if (s.lockDay && day <= s.lockDay) return `The books are locked up to ${s.lockDay}. An admin can change the lock date in Accounts → Settings.`;
  return null;
}

/* ---------------- Automatic entries ---------------- */

const businessParty = (o: { gstin: string | null; shipName: string; business?: { businessName: string } | null }) => o.business?.businessName ?? (o.gstin ? o.shipName : null);

async function autoEntries(from: Date, to: Date, c: Record<SysKey, string>): Promise<Entry[]> {
  const settings = await getSettings();
  const range = { gte: from, lte: to };
  const [orders, notes, gateway, settlements, b2b, cod, wallet, freeCards, pos, supplierPayments] = await Promise.all([
    db.order.findMany({
      where: {
        createdAt: range,
        OR: [
          { status: { in: SALE_STATUSES } },
          { status: "CANCELLED", paymentStatus: { in: ["REFUND_PENDING", "PART_PAID"] } },
          { status: { in: ["CANCELLED", "RTO", "REFUNDED"] }, creditNotes: { some: {} } },
        ],
      },
      include: reportOrderInclude,
    }),
    db.creditNote.findMany({ where: { createdAt: range }, include: { order: { select: { id: true, number: true, shipState: true, shipName: true, gstin: true, business: { select: { businessName: true } } } } } }),
    db.gatewayPayment.findMany({
      // Not the courier's cash-on-delivery remittances (gateway "COD"): the customer is already credited when
      // the order is delivered (COD_COLLECTED below), and the payout clears the courier account instead.
      where: { capturedAt: range, gateway: { not: "COD" }, OR: [{ kind: "PAYMENT", status: { in: ["captured", "refunded"] } }, { kind: "REFUND", status: { notIn: ["failed"] } }] },
      include: { order: { select: { id: true, number: true, gstin: true, shipName: true, business: { select: { businessName: true } } } } },
    }),
    db.settlement.findMany({ where: { settledAt: range } }),
    db.b2BPayment.findMany({ where: { receivedAt: range }, include: { business: { select: { businessName: true } }, order: { select: { id: true, number: true } } } }),
    db.order.findMany({ where: { paymentMethod: "COD", paymentStatus: { in: ["PAID", "REFUNDED", "REFUND_PENDING"] }, deliveredAt: range }, select: { id: true, number: true, totalPaise: true, codAdvancePaise: true, codAdvancePaid: true, walletPaise: true, deliveredAt: true, gstin: true, shipName: true, businessId: true, business: { select: { businessName: true } } } }),
    db.walletEntry.findMany({ where: { createdAt: range, type: { not: "GIFT_CARD" } }, include: { user: { select: { name: true, phone: true } } } }),
    db.giftCard.findMany({ where: { issuedBy: { not: null }, createdAt: range, status: { not: "CANCELLED" } }, select: { id: true, last4: true, amountPaise: true, createdAt: true } }),
    db.purchaseOrder.findMany({
      // Dated by the supplier's bill; until it is entered, by the day the order was sent (never "last edited",
      // which would move the purchase into another month every time the order is touched).
      where: { status: { in: ["PARTLY_RECEIVED", "RECEIVED", "CLOSED"] }, OR: [{ invoiceDate: range }, { invoiceDate: null, sentAt: range }, { invoiceDate: null, sentAt: null, createdAt: range }] },
      include: { supplier: true, items: true },
    }),
    db.supplierPayment.findMany({ where: { paidAt: range }, include: { supplier: { select: { name: true } }, po: { select: { id: true, number: true } } } }),
  ]);
  const out: Entry[] = [];

  for (const o of orders) {
    const t = orderTaxLines(o, settings.shippingGstPct);
    const taxable = (pred: (key: string) => boolean) => t.lines.filter((l) => pred(l.key)).reduce((s, l) => s + l.taxable, 0);
    const party = o.businessId || o.gstin ? businessParty(o) ?? o.shipName : null;
    out.push(entry(
      { key: `sale:${o.id}`, date: o.createdAt, type: "SALE", number: o.number, narration: `Sale to ${party ?? o.shipName}`, href: `/admin/orders/${o.id}` },
      [
        [party ? c.businessCustomers : c.customers, o.totalPaise, party],
        [c.sales, -taxable((k) => k !== "shipping" && k !== "giftwrap")],
        [c.shippingIncome, -taxable((k) => k === "shipping")],
        [c.giftWrapIncome, -taxable((k) => k === "giftwrap")],
        [c.outputCgst, -t.totals.cgst], [c.outputSgst, -t.totals.sgst], [c.outputIgst, -t.totals.igst],
        [c.roundOff, -(o.totalPaise - t.totals.gross)],
      ],
    ));
  }

  for (const n of notes) {
    const lines = parseCreditLines(n.lines);
    const sum = (pick: (l: (typeof lines)[number]) => number, pred: (l: (typeof lines)[number]) => boolean = () => true) => lines.filter(pred).reduce((t, l) => t + pick(l), 0);
    const gross = sum((l) => l.taxablePaise + l.taxPaise);
    const party = n.order.gstin ? businessParty(n.order) ?? n.order.shipName : null;
    out.push(entry(
      { key: `cn:${n.id}`, date: n.createdAt, type: "CREDIT_NOTE", number: n.number, narration: `Credit note on ${n.order.number}`, href: `/admin/orders/${n.order.id}` },
      [
        [c.sales, sum((l) => l.taxablePaise, (l) => l.key !== "shipping" && l.key !== "giftwrap")],
        [c.shippingIncome, sum((l) => l.taxablePaise, (l) => l.key === "shipping")],
        [c.giftWrapIncome, sum((l) => l.taxablePaise, (l) => l.key === "giftwrap")],
        [c.outputCgst, sum((l) => l.cgstPaise)], [c.outputSgst, sum((l) => l.sgstPaise)], [c.outputIgst, sum((l) => l.igstPaise)],
        [c.roundOff, n.totalPaise - gross],
        [party ? c.businessCustomers : c.customers, -n.totalPaise, party],
      ],
    ));
  }

  for (const g of gateway) {
    const party = g.order && g.order.gstin ? businessParty(g.order) ?? g.order.shipName : null;
    const customerSide: [string, number, string | null] = g.order ? [party ? c.businessCustomers : c.customers, 0, party] : [c.walletLiability, 0, null];
    const href = g.order ? `/admin/orders/${g.order.id}` : "/admin/payments";
    if (g.kind === "PAYMENT") {
      out.push(entry(
        { key: `gw:${g.id}`, date: g.capturedAt, type: "GATEWAY_RECEIPT", number: g.order?.number ?? "Gift card", narration: `Online payment ${g.paymentId}`, href },
        [[c.gatewayClearing, g.amountPaise], [customerSide[0], -g.amountPaise, customerSide[2]]],
      ));
    } else {
      out.push(entry(
        { key: `gw:${g.id}`, date: g.capturedAt, type: "GATEWAY_REFUND", number: g.order?.number ?? "Refund", narration: `Online refund ${g.paymentId}`, href },
        [[customerSide[0], g.amountPaise, customerSide[2]], [c.gatewayClearing, -g.amountPaise]],
      ));
    }
  }

  for (const s of settlements) {
    out.push(entry(
      { key: `settle:${s.id}`, date: s.settledAt, type: "SETTLEMENT", number: s.settlementId, narration: `${s.gateway === "COD" ? "Courier COD remittance" : "Gateway payout"}${s.utr ? ` (UTR ${s.utr})` : ""}`, href: "/admin/payments" },
      [[c.bank, s.amountPaise], [c.gatewayCharges, s.feesPaise], [c.inputIgst, s.taxPaise], [s.gateway === "COD" ? c.codCourier : c.gatewayClearing, -(s.amountPaise + s.feesPaise + s.taxPaise)]],
    ));
  }

  for (const p of b2b) {
    out.push(entry(
      { key: `b2b:${p.id}`, date: p.receivedAt, type: "B2B_RECEIPT", number: p.order.number, narration: `${p.business.businessName}: ${p.method} ${p.reference}`, href: `/admin/orders/${p.order.id}` },
      [[p.method === "CASH" ? c.cash : c.bank, p.amountPaise], [c.businessCustomers, -p.amountPaise, p.business.businessName]],
    ));
  }

  for (const o of cod) {
    // An advance staff waived (never paid) was collected in cash with the rest.
    const amount = o.totalPaise - (o.codAdvancePaid ? o.codAdvancePaise : 0) - o.walletPaise;
    if (amount <= 0 || !o.deliveredAt) continue;
    const party = o.businessId || o.gstin ? businessParty(o) ?? o.shipName : null;
    out.push(entry(
      { key: `cod:${o.id}`, date: o.deliveredAt, type: "COD_COLLECTED", number: o.number, narration: "Cash collected on delivery", href: `/admin/orders/${o.id}` },
      [[c.codCourier, amount], [party ? c.businessCustomers : c.customers, -amount, party]],
    ));
  }

  // Wallet money spent on (or returned from) a GSTIN or business order moves on that order's account, same as its sale.
  const walletOrderIds = [...new Set(wallet.filter((w) => w.orderId && ["SPEND", "SPEND_REVERSAL", "REFUND"].includes(w.type)).map((w) => w.orderId!))];
  const walletOrders = new Map(
    (walletOrderIds.length ? await db.order.findMany({ where: { id: { in: walletOrderIds } }, select: { id: true, gstin: true, shipName: true, businessId: true, business: { select: { businessName: true } } } }) : [])
      .map((o) => [o.id, o.businessId || o.gstin ? businessParty(o) ?? o.shipName : null] as const),
  );
  for (const w of wallet) {
    const who = w.user.name ?? w.user.phone;
    const orderParty = w.orderId ? walletOrders.get(w.orderId) ?? null : null;
    // The account on the other side of the wallet. Amount + (wallet credited): Dr other · Cr wallet; amount −: the reverse.
    const other: Record<string, string> = { REFUND: c.customers, SPEND: c.customers, SPEND_REVERSAL: c.customers, ADJUST: c.discounts, EXPIRE: c.otherIncome };
    const o = other[w.type];
    if (!o || !w.amountPaise) continue;
    const acct = o === c.customers && orderParty ? c.businessCustomers : o;
    const party = acct === c.businessCustomers ? orderParty : null;
    const amt = Math.abs(w.amountPaise);
    const lines: [string, number, string | null][] = w.amountPaise > 0 ? [[acct, amt, party], [c.walletLiability, -amt, null]] : [[c.walletLiability, amt, null], [acct, -amt, party]];
    out.push(entry(
      { key: `wallet:${w.id}`, date: w.createdAt, type: "WALLET", number: w.type.replace("_", " ").toLowerCase(), narration: `Wallet: ${who}${w.note ? ` · ${w.note}` : ""}`, href: "/admin/gift-cards" },
      lines,
    ));
  }

  for (const g of freeCards) {
    out.push(entry(
      { key: `giftcard:${g.id}`, date: g.createdAt, type: "GIFT_CARD", number: `Card …${g.last4}`, narration: "Gift card given free by staff", href: "/admin/gift-cards" },
      [[c.discounts, g.amountPaise], [c.walletLiability, -g.amountPaise]],
    ));
  }

  for (const po of pos) {
    const lines = po.items.filter((i) => i.receivedQty > 0).map((i) => lineAmounts(i.receivedQty, i.unitCostPaise, i.gstRatePct));
    if (!lines.length) continue;
    const intra = isIntraStateSupplier(po.supplier.state);
    const taxable = lines.reduce((s, l) => s + l.taxable, 0);
    const g = splitGst(lines.reduce((s, l) => s + l.tax, 0), intra);
    const total = taxable + g.cgst + g.sgst + g.igst + po.freightPaise;
    out.push(entry(
      { key: `po:${po.id}`, date: po.invoiceDate ?? po.sentAt ?? po.createdAt, type: "PURCHASE", number: po.invoiceNo ? `${po.number} / ${po.invoiceNo}` : po.number, narration: `Purchase from ${po.supplier.name}`, href: `/admin/purchase-orders/${po.id}` },
      [[c.purchases, taxable], [c.freightInward, po.freightPaise], [c.inputCgst, g.cgst], [c.inputSgst, g.sgst], [c.inputIgst, g.igst], [c.suppliers, -total, po.supplier.name]],
    ));
  }

  for (const p of supplierPayments) {
    out.push(entry(
      { key: `supay:${p.id}`, date: p.paidAt, type: "SUPPLIER_PAYMENT", number: p.po?.number ?? p.reference, narration: `Paid ${p.supplier.name}: ${p.method} ${p.reference}`, href: p.po ? `/admin/purchase-orders/${p.po.id}` : "/admin/suppliers" },
      [[c.suppliers, p.amountPaise, p.supplier.name], [p.method === "CASH" ? c.cash : c.bank, -p.amountPaise]],
    ));
  }
  return out;
}

async function voucherEntries(from: Date, to: Date): Promise<Entry[]> {
  const vs = await db.voucher.findMany({ where: { date: { gte: from, lte: to }, cancelledAt: null }, include: { lines: { include: { account: { select: { code: true } } } } } });
  return vs.map((v) => ({
    key: `voucher:${v.id}`, date: v.date, type: v.type, number: v.number, narration: v.narration + (v.partyName ? ` · ${v.partyName}` : ""), href: `/admin/books/vouchers/${v.id}`,
    lines: v.lines.map((l) => ({ account: l.account.code, debit: l.debitPaise, credit: l.creditPaise, party: l.party, note: l.note })),
  }));
}

/** All entries from the books start to `to` (inclusive), oldest first. */
export async function loadEntries(to: Date): Promise<Entry[]> {
  const s = await getBooksSetting();
  if (to < s.startDate) return [];
  const c = await sysCodes();
  const [auto, manual] = await Promise.all([autoEntries(s.startDate, to, c), voucherEntries(s.startDate, to)]);
  return [...auto, ...manual].sort((a, b) => +a.date - +b.date || a.number.localeCompare(b.number));
}

/** Closing stock values: latest on or before a day. */
export async function stockOn(day: Date) {
  const v = await db.stockValue.findFirst({ where: { date: { lte: day } }, orderBy: { date: "desc" } });
  return v?.valuePaise ?? null;
}

/** Stock at the start and end of a period, falling back to the stock account's opening balance. */
export async function stockFor(from: Date, to: Date) {
  const [accounts, s] = await Promise.all([loadAccounts(), getBooksSetting()]);
  const base = accounts.find((a) => a.systemKey === "stock")?.openingPaise ?? 0;
  const opening = from <= s.startDate ? base : (await stockOn(new Date(+from - 1))) ?? base;
  const closing = (await stockOn(to)) ?? opening;
  return { opening, closing, booksOpening: base };
}

/** Value of stock on hand now, at batch cost (or the pack's default cost), excluding GST. */
export async function stockValueFromBatches() {
  const batches = await db.batch.findMany({ where: { qtyOnHand: { gt: 0 } }, select: { qtyOnHand: true, costPaise: true, variant: { select: { costPaise: true } } } });
  let value = 0, missing = 0;
  for (const b of batches) {
    const cost = b.costPaise ?? b.variant.costPaise;
    if (cost == null) missing += b.qtyOnHand;
    else value += cost * b.qtyOnHand;
  }
  return { value, missingUnits: missing };
}

export const fmtDay = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
