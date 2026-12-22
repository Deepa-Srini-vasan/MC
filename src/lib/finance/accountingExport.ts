import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { orderTaxLines, homeState, isIntraState } from "@/lib/finance/tax";
import { gstInvoiceOrders, creditNotesInRange, istDay, istStart, type Range } from "@/lib/finance/reports";
import { parseCreditLines, CN_REASON_LABEL, type CreditLine } from "@/lib/finance/creditNotes";
import { lineAmounts, isIntraStateSupplier, splitGst } from "@/lib/inventory/purchasing";
import { GST_STATE_CODES } from "@/lib/finance/gstin";

/**
 * Exports for the accountant: Tally Prime XML vouchers, Zoho Books CSVs and plain registers.
 *
 * LEDGER NAMES: the Tally vouchers post to the ledgers below. Rename them here so they match the
 * ledgers in your Tally company exactly (Tally refuses a voucher whose ledger doesn't exist, unless
 * the export is run with "include ledger masters"). Sales ledgers are per GST rate, e.g. "Sales @ 5%".
 *
 * Amounts: sales are booked at the GST taxable value AFTER discounts (offers, coupons, points), the
 * same figures as the tax invoice, so there is no separate discount ledger; any paisa difference
 * between the invoice lines and the invoice total goes to the round-off ledger.
 */
export const LEDGERS = {
  /** Party for consumer (B2C) invoices and their credit notes. B2B uses the business name. */
  cashSales: "Cash Sales",
  sales: (rate: number) => `Sales @ ${rate}%`,
  shipping: (rate: number) => `Shipping Charges @ ${rate}%`,
  giftWrap: (rate: number) => `Gift Wrap Charges @ ${rate}%`,
  outputCgst: "Output CGST",
  outputSgst: "Output SGST",
  outputIgst: "Output IGST",
  roundOff: "Round Off",
  purchase: (rate: number) => `Purchase @ ${rate}%`,
  inputCgst: "Input CGST",
  inputSgst: "Input SGST",
  inputIgst: "Input IGST",
  freightInward: "Freight Inward",
  /** Money received through the payment gateway (receipt vouchers). */
  gatewayClearing: "Razorpay Clearing",
  /** Bank account for business (B2B) payments received by NEFT/UPI/cheque. */
  bank: "Bank Account",
} as const;

/** Tally groups used only when ledger masters are included. */
const GROUPS = { debtors: "Sundry Debtors", creditors: "Sundry Creditors", sales: "Sales Accounts", purchase: "Purchase Accounts", duties: "Duties & Taxes", indirectExp: "Indirect Expenses", bank: "Bank Accounts" };

/* ---------------- Data ---------------- */

export async function loadAccountingData(range: Range, opts: { receipts?: boolean } = {}) {
  const settings = await getSettings();
  const [orders, notes, pos, gateway, b2b] = await Promise.all([
    gstInvoiceOrders(range),
    creditNotesInRange(range),
    db.purchaseOrder.findMany({
      where: {
        status: { in: ["PARTLY_RECEIVED", "RECEIVED", "CLOSED"] },
        OR: [
          { invoiceDate: { gte: istStart(range.from), lt: dayAfter(range.to) } },
          { invoiceDate: null, sentAt: { gte: istStart(range.from), lt: dayAfter(range.to) } },
          { invoiceDate: null, sentAt: null, createdAt: { gte: istStart(range.from), lt: dayAfter(range.to) } },
        ],
      },
      include: { supplier: true, items: true },
      orderBy: { createdAt: "asc" },
    }),
    opts.receipts
      ? db.gatewayPayment.findMany({ where: { kind: "PAYMENT", status: { in: ["captured", "refunded"] }, capturedAt: { gte: istStart(range.from), lt: dayAfter(range.to) } }, include: { order: { select: { number: true, gstin: true, shipName: true, business: { select: { businessName: true } } } } }, orderBy: { capturedAt: "asc" } })
      : Promise.resolve([]),
    opts.receipts
      ? db.b2BPayment.findMany({ where: { receivedAt: { gte: istStart(range.from), lt: dayAfter(range.to) } }, include: { business: { select: { businessName: true } }, order: { select: { number: true } } }, orderBy: { receivedAt: "asc" } })
      : Promise.resolve([]),
  ]);
  const invoices = orders.map((o) => {
    const t = orderTaxLines(o, settings.shippingGstPct);
    const partyName = o.gstin ? o.business?.businessName ?? o.shipName : null;
    return { o, t, partyName, roundOff: o.totalPaise - t.totals.gross };
  });
  const returnIds = notes.map((c) => c.returnId).filter((x): x is string => !!x);
  const returns = returnIds.length ? await db.returnRequest.findMany({ where: { id: { in: returnIds } }, select: { id: true, number: true } }) : [];
  const returnNo = new Map(returns.map((r) => [r.id, r.number]));
  const creditNotes = notes.map((c) => ({ c, lines: parseCreditLines(c.lines), intra: isIntraState(c.order.shipState), partyName: c.order.gstin ? c.order.business?.businessName ?? c.order.shipName : null, returnNumber: c.returnId ? returnNo.get(c.returnId) ?? "" : "" }));
  const purchases = pos
    .map((po) => {
      const intra = isIntraStateSupplier(po.supplier.state);
      const lines = po.items.filter((i) => i.receivedQty > 0).map((i) => ({ ...lineAmounts(i.receivedQty, i.unitCostPaise, i.gstRatePct), i }));
      const freight = lines.length ? po.freightPaise : 0;
      return { po, intra, lines, freight, total: lines.reduce((s, l) => s + l.total, 0) + freight, date: po.invoiceDate ?? po.sentAt ?? po.createdAt };
    })
    .filter((p) => p.lines.length > 0);
  return { range, invoices, creditNotes, purchases, gateway, b2b };
}
export type AccountingData = Awaited<ReturnType<typeof loadAccountingData>>;

function dayAfter(day: string) {
  return new Date(istStart(day).getTime() + 86_400_000);
}

/* ---------------- Tally Prime XML ---------------- */

/** Escapes text for XML (and drops control characters XML 1.0 doesn't allow). */
export function xmlEscape(v: string) {
  return v
     
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
const tag = (name: string, value: string | number) => `<${name}>${xmlEscape(String(value))}</${name}>`;
const tallyDate = (d: Date) => istDay(d).replace(/-/g, "");
const amt = (paise: number) => (paise / 100).toFixed(2);

type Entry = { ledger: string; paise: number }; // paise > 0 = debit, < 0 = credit

/** Tally: debits are negative with ISDEEMEDPOSITIVE=Yes, credits positive with No. */
function ledgerEntries(entries: Entry[]) {
  return entries
    .filter((e) => e.paise !== 0)
    .map((e) => `<ALLLEDGERENTRIES.LIST>${tag("LEDGERNAME", e.ledger)}${tag("ISDEEMEDPOSITIVE", e.paise > 0 ? "Yes" : "No")}${tag("AMOUNT", amt(-e.paise))}</ALLLEDGERENTRIES.LIST>`)
    .join("");
}

function voucher(v: { type: string; date: Date; number: string; reference?: string; refDate?: Date; party: string; partyGstin?: string | null; state?: string; narration: string; entries: Entry[] }) {
  const sum = v.entries.reduce((s, e) => s + e.paise, 0);
  if (sum !== 0) throw new Error(`Voucher ${v.number} doesn't balance by ${sum} paise`);
  return [
    `<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="${xmlEscape(v.type)}" ACTION="Create" OBJVIEW="Accounting Voucher View">`,
    tag("DATE", tallyDate(v.date)),
    tag("VOUCHERTYPENAME", v.type),
    tag("VOUCHERNUMBER", v.number),
    v.reference ? tag("REFERENCE", v.reference) : "",
    v.refDate ? tag("REFERENCEDATE", tallyDate(v.refDate)) : "",
    tag("PARTYLEDGERNAME", v.party),
    v.partyGstin ? tag("PARTYGSTIN", v.partyGstin) : "",
    v.state ? tag("STATENAME", v.state) + tag("PLACEOFSUPPLY", v.state) : "",
    tag("PERSISTEDVIEW", "Accounting Voucher View"),
    tag("ISINVOICE", "No"),
    tag("NARRATION", v.narration),
    ledgerEntries(v.entries),
    "</VOUCHER></TALLYMESSAGE>",
  ].join("");
}

function taxEntries(lines: { cgst: number; sgst: number; igst: number }[], side: 1 | -1, names: { c: string; s: string; i: string }): Entry[] {
  const c = lines.reduce((t, l) => t + l.cgst, 0), s = lines.reduce((t, l) => t + l.sgst, 0), i = lines.reduce((t, l) => t + l.igst, 0);
  return [{ ledger: names.c, paise: side * c }, { ledger: names.s, paise: side * s }, { ledger: names.i, paise: side * i }];
}

/** Income ledger for an invoice / credit note line. */
const incomeLedger = (key: string, rate: number) => (key === "shipping" ? LEDGERS.shipping(rate) : key === "giftwrap" ? LEDGERS.giftWrap(rate) : LEDGERS.sales(rate));

function groupBy<T>(items: T[], key: (t: T) => string, val: (t: T) => number) {
  const m = new Map<string, number>();
  for (const t of items) m.set(key(t), (m.get(key(t)) ?? 0) + val(t));
  return [...m].map(([ledger, paise]) => ({ ledger, paise }));
}

export function tallyXml(d: AccountingData, opts: { company?: string; masters?: boolean } = {}) {
  const out: string[] = [];
  const outputTax = { c: LEDGERS.outputCgst, s: LEDGERS.outputSgst, i: LEDGERS.outputIgst };
  const inputTax = { c: LEDGERS.inputCgst, s: LEDGERS.inputSgst, i: LEDGERS.inputIgst };

  if (opts.masters) {
    const ledgers = new Map<string, { parent: string; gstin?: string | null; state?: string | null }>();
    const add = (name: string, parent: string, extra: { gstin?: string | null; state?: string | null } = {}) => { if (!ledgers.has(name)) ledgers.set(name, { parent, ...extra }); };
    add(LEDGERS.cashSales, GROUPS.debtors);
    for (const x of [LEDGERS.outputCgst, LEDGERS.outputSgst, LEDGERS.outputIgst, LEDGERS.inputCgst, LEDGERS.inputSgst, LEDGERS.inputIgst]) add(x, GROUPS.duties);
    add(LEDGERS.roundOff, GROUPS.indirectExp);
    add(LEDGERS.freightInward, GROUPS.indirectExp);
    for (const { o, t, partyName } of d.invoices) {
      if (partyName) add(partyName, GROUPS.debtors, { gstin: o.gstin, state: o.shipState });
      for (const l of t.lines) add(incomeLedger(l.key, l.rate), GROUPS.sales);
    }
    for (const { c, lines, partyName } of d.creditNotes) {
      if (partyName) add(partyName, GROUPS.debtors, { gstin: c.order.gstin, state: c.order.shipState });
      for (const l of lines) add(incomeLedger(l.key, l.gstRatePct), GROUPS.sales);
    }
    for (const p of d.purchases) {
      add(p.po.supplier.name, GROUPS.creditors, { gstin: p.po.supplier.gstin, state: p.po.supplier.state });
      for (const l of p.lines) add(LEDGERS.purchase(l.i.gstRatePct), GROUPS.purchase);
    }
    if (d.gateway.length) add(LEDGERS.gatewayClearing, GROUPS.bank);
    if (d.b2b.length) add(LEDGERS.bank, GROUPS.bank);
    for (const [name, m] of ledgers) {
      out.push(`<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="${xmlEscape(name)}" ACTION="Create">${tag("NAME", name)}${tag("PARENT", m.parent)}${m.gstin ? tag("PARTYGSTIN", m.gstin) + tag("GSTREGISTRATIONTYPE", "Regular") : ""}${m.state ? tag("LEDSTATENAME", m.state) : ""}${m.parent === GROUPS.debtors || m.parent === GROUPS.creditors ? tag("ISBILLWISEON", "Yes") : ""}</LEDGER></TALLYMESSAGE>`);
    }
  }

  // Sales: Dr party (invoice total); Cr sales by rate, charges, output GST; round-off either side.
  for (const { o, t, partyName, roundOff } of d.invoices) {
    const party = partyName ?? LEDGERS.cashSales;
    const entries: Entry[] = [
      { ledger: party, paise: o.totalPaise },
      ...groupBy(t.lines, (l) => incomeLedger(l.key, l.rate), (l) => -l.taxable),
      ...taxEntries(t.lines, -1, outputTax),
      { ledger: LEDGERS.roundOff, paise: -roundOff },
    ];
    out.push(voucher({ type: "Sales", date: o.createdAt, number: o.number, party, partyGstin: o.gstin, state: o.shipState, narration: `Order ${o.number} · ${o.business?.businessName ?? o.shipName} · ${o.paymentMethod}${o.couponCode ? ` · coupon ${o.couponCode}` : ""}`, entries }));
  }

  // Credit notes: Dr sales by rate and output GST; Cr party.
  for (const { c, lines, partyName } of d.creditNotes) {
    const party = partyName ?? LEDGERS.cashSales;
    const entries: Entry[] = [
      ...groupBy(lines, (l) => incomeLedger(l.key, l.gstRatePct), (l) => l.taxablePaise),
      ...taxEntries(lines.map((l) => ({ cgst: l.cgstPaise, sgst: l.sgstPaise, igst: l.igstPaise })), 1, outputTax),
      { ledger: party, paise: -c.totalPaise },
    ];
    out.push(voucher({ type: "Credit Note", date: c.createdAt, number: c.number, reference: c.order.number, refDate: c.order.createdAt, party, partyGstin: c.order.gstin, state: c.order.shipState, narration: `${CN_REASON_LABEL[c.reason] ?? c.reason} against invoice ${c.order.number}${c.note ? ` · ${c.note}` : ""}`, entries }));
  }

  // Purchases (goods received against POs): Dr purchase by rate, input GST, freight; Cr supplier.
  for (const p of d.purchases) {
    const entries: Entry[] = [
      ...groupBy(p.lines, (l) => LEDGERS.purchase(l.i.gstRatePct), (l) => l.taxable),
      ...taxEntries(p.lines.map((l) => splitGst(l.tax, p.intra)), 1, inputTax),
      { ledger: LEDGERS.freightInward, paise: p.freight },
      { ledger: p.po.supplier.name, paise: -p.total },
    ];
    out.push(voucher({ type: "Purchase", date: p.date, number: p.po.invoiceNo || p.po.number, reference: p.po.number, refDate: p.po.invoiceDate ?? undefined, party: p.po.supplier.name, partyGstin: p.po.supplier.gstin, state: p.po.supplier.state ?? undefined, narration: `PO ${p.po.number}${p.po.invoiceNo ? ` · supplier bill ${p.po.invoiceNo}` : ""}${p.po.status === "PARTLY_RECEIVED" ? " · goods received so far" : ""}`, entries }));
  }

  // Receipts (optional): money in from the gateway and from business customers.
  for (const g of d.gateway) {
    const party = g.order?.gstin ? g.order.business?.businessName ?? g.order.shipName : LEDGERS.cashSales;
    out.push(voucher({ type: "Receipt", date: g.capturedAt, number: g.paymentId, party, narration: `Gateway payment ${g.paymentId}${g.order ? ` for ${g.order.number}` : ""}`, entries: [{ ledger: LEDGERS.gatewayClearing, paise: g.amountPaise }, { ledger: party, paise: -g.amountPaise }] }));
  }
  for (const b of d.b2b) {
    out.push(voucher({ type: "Receipt", date: b.receivedAt, number: `${b.order.number}-${b.reference}`.slice(0, 60), party: b.business.businessName, narration: `${b.method} ${b.reference} for ${b.order.number}`, entries: [{ ledger: LEDGERS.bank, paise: b.amountPaise }, { ledger: b.business.businessName, paise: -b.amountPaise }] }));
  }

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<ENVELOPE><HEADER>${tag("TALLYREQUEST", "Import Data")}</HEADER><BODY><IMPORTDATA>`,
    `<REQUESTDESC>${tag("REPORTNAME", "Vouchers")}${opts.company ? `<STATICVARIABLES>${tag("SVCURRENTCOMPANY", opts.company)}</STATICVARIABLES>` : ""}</REQUESTDESC>`,
    `<REQUESTDATA>`,
    ...out,
    `</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`,
  ].join("\n");
}

/* ---------------- Zoho Books CSVs (verify the column names with your accountant) ---------------- */

/** Zoho Books' two-letter state codes for Place of Supply. TODO(verify) against Zoho's import template. */
const ZOHO_STATE: Record<string, string> = {
  "Jammu and Kashmir": "JK", "Himachal Pradesh": "HP", Punjab: "PB", Chandigarh: "CH", Uttarakhand: "UT", Haryana: "HR", Delhi: "DL", Rajasthan: "RJ",
  "Uttar Pradesh": "UP", Bihar: "BR", Sikkim: "SK", "Arunachal Pradesh": "AR", Nagaland: "NL", Manipur: "MN", Mizoram: "MZ", Tripura: "TR",
  Meghalaya: "ML", Assam: "AS", "West Bengal": "WB", Jharkhand: "JH", Odisha: "OR", Chhattisgarh: "CG", "Madhya Pradesh": "MP", Gujarat: "GJ",
  "Dadra and Nagar Haveli and Daman and Diu": "DN", Maharashtra: "MH", Karnataka: "KA", Goa: "GA", Lakshadweep: "LD", Kerala: "KL", "Tamil Nadu": "TN",
  Puducherry: "PY", "Andaman and Nicobar Islands": "AN", Telangana: "TS", "Andhra Pradesh": "AD", Ladakh: "LA",
};
const zohoState = (s: string | null | undefined) => (s ? ZOHO_STATE[s] ?? s : "");
const zohoDate = (d: Date) => istDay(d);
const r2 = (paise: number) => (paise / 100).toFixed(2);
/** Price per unit before GST, to 2 decimals; the invoice-level Adjustment absorbs the rounding. */
const unitPrice = (taxable: number, qty: number) => r2(Math.round(taxable / Math.max(1, qty)));

export function zohoInvoices(d: AccountingData) {
  const header = ["Invoice Date", "Invoice Number", "Invoice Status", "Customer Name", "GST Treatment", "GST Identification Number (GSTIN)", "Place of Supply", "Item Name", "SKU", "HSN/SAC", "Item Type", "Quantity", "Item Price", "Is Inclusive Tax", "Item Tax", "Item Tax %", "Item Tax Type", "Adjustment", "Adjustment Description", "Currency Code", "Notes"];
  const rows: (string | number)[][] = [];
  for (const { o, t, partyName } of d.invoices) {
    // What Zoho will add up from our rows (price × qty + tax), so the adjustment brings it to the invoice total.
    const zohoTotal = t.lines.filter((l) => l.gross > 0).reduce((s, l) => s + Math.round(l.taxable / Math.max(1, l.qty)) * l.qty + l.tax, 0);
    const adjust = o.totalPaise - zohoTotal;
    t.lines.filter((l) => l.gross > 0).forEach((l, i) => {
      rows.push([
        zohoDate(o.createdAt), o.number, "Sent", partyName ?? LEDGERS.cashSales, o.gstin ? "business_gst" : "consumer", o.gstin ?? "", zohoState(o.shipState),
        l.variantLabel ? `${l.description} ${l.variantLabel}` : l.description, l.sku, l.hsn, l.key === "shipping" || l.key === "giftwrap" ? "service" : "goods",
        l.qty, unitPrice(l.taxable, l.qty), "false", `GST${l.rate}`, l.rate, l.rate === 0 ? "" : "ItemAmount",
        i === 0 ? r2(adjust) : "", i === 0 && adjust ? "Rounding" : "", "INR", i === 0 ? `Order ${o.number}` : "",
      ]);
    });
  }
  return { header, rows };
}

export function zohoCreditNotes(d: AccountingData) {
  const header = ["Credit Note Date", "Credit Note Number", "Credit Note Status", "Customer Name", "Reference Invoice", "Reference Invoice Date", "Reason", "GST Treatment", "GST Identification Number (GSTIN)", "Place of Supply", "Item Name", "HSN/SAC", "Quantity", "Item Price", "Is Inclusive Tax", "Item Tax", "Item Tax %", "Adjustment", "Currency Code"];
  const rows: (string | number)[][] = [];
  for (const { c, lines, partyName } of d.creditNotes) {
    const zohoTotal = lines.reduce((s, l) => s + Math.round(l.taxablePaise / Math.max(1, l.qty || 1)) * Math.max(1, l.qty || 1) + l.taxPaise, 0);
    lines.forEach((l: CreditLine, i) => {
      const q = Math.max(1, l.qty || 1);
      rows.push([
        zohoDate(c.createdAt), c.number, "Open", partyName ?? LEDGERS.cashSales, c.order.number, zohoDate(c.order.createdAt), CN_REASON_LABEL[c.reason] ?? c.reason,
        c.order.gstin ? "business_gst" : "consumer", c.order.gstin ?? "", zohoState(c.order.shipState), l.description, l.hsn, q, unitPrice(l.taxablePaise, q), "false",
        `GST${l.gstRatePct}`, l.gstRatePct, i === 0 ? r2(c.totalPaise - zohoTotal) : "", "INR",
      ]);
    });
  }
  return { header, rows };
}

export function zohoBills(d: AccountingData) {
  const header = ["Bill Date", "Bill Number", "PurchaseOrder", "Vendor Name", "GST Treatment", "GST Identification Number (GSTIN)", "Source of Supply", "Destination of Supply", "Due Date", "Item Name", "Account", "HSN/SAC", "Quantity", "Rate", "Is Inclusive Tax", "Tax Name", "Tax Percentage", "Adjustment", "Adjustment Description", "Currency Code"];
  const rows: (string | number)[][] = [];
  for (const p of d.purchases) {
    p.lines.forEach((l, i) => {
      rows.push([
        zohoDate(p.date), p.po.invoiceNo || p.po.number, p.po.number, p.po.supplier.name, p.po.supplier.gstin ? "business_gst" : "business_none", p.po.supplier.gstin ?? "",
        zohoState(p.po.supplier.state), zohoState(homeState()), p.po.dueDate ? zohoDate(p.po.dueDate) : "", l.i.description, "Cost of Goods Sold", l.i.hsnCode ?? "",
        l.i.receivedQty, r2(l.i.unitCostPaise), "false", `GST${l.i.gstRatePct}`, l.i.gstRatePct, i === 0 ? r2(p.freight) : "", i === 0 && p.freight ? "Freight" : "", "INR",
      ]);
    });
  }
  return { header, rows };
}

/* ---------------- Registers ---------------- */

const STATE_CODE = Object.fromEntries(Object.entries(GST_STATE_CODES).map(([code, name]) => [name.toLowerCase(), code]));
const pos = (state: string) => `${STATE_CODE[state.toLowerCase()] ?? "??"}-${state}`;
const inr = (paise: number) => Math.round(paise) / 100;

export function salesRegister(d: AccountingData, creditByOrder: Map<string, string[]>) {
  const header = ["Invoice date", "Invoice number", "Customer", "GSTIN", "Place of supply", "Channel", "Order status", "Payment method", "Payment status",
    "Taxable value (₹)", "CGST (₹)", "SGST (₹)", "IGST (₹)", "Total GST (₹)", "Round-off (₹)", "Invoice total (₹)", "Rates", "Refunded (₹)", "Credit notes"];
  const rows = d.invoices.map(({ o, t, roundOff }) => [
    istDay(o.createdAt), o.number, o.business?.businessName ?? o.shipName, o.gstin ?? "", pos(o.shipState), o.channel, o.status, o.paymentMethod, o.paymentStatus,
    inr(t.totals.taxable), inr(t.totals.cgst), inr(t.totals.sgst), inr(t.totals.igst), inr(t.totals.tax), inr(roundOff), inr(o.totalPaise),
    [...new Set(t.lines.filter((l) => l.gross > 0).map((l) => `${l.rate}%`))].join(" "), inr(o.refundedPaise), (creditByOrder.get(o.id) ?? []).join(" "),
  ]);
  return { header, rows };
}

export function creditNoteRegister(d: AccountingData) {
  const header = ["Credit note date", "Credit note number", "Against invoice", "Invoice date", "Customer", "GSTIN", "Place of supply", "Reason", "Note",
    "Taxable value (₹)", "CGST (₹)", "SGST (₹)", "IGST (₹)", "Total GST (₹)", "Credit note total (₹)", "Units taken back", "Return", "Issued by"];
  const rows = d.creditNotes.map(({ c, lines, returnNumber }) => {
    const s = (k: keyof Pick<CreditLine, "taxablePaise" | "cgstPaise" | "sgstPaise" | "igstPaise" | "taxPaise" | "qty">) => lines.reduce((t, l) => t + l[k], 0);
    return [
      istDay(c.createdAt), c.number, c.order.number, istDay(c.order.createdAt), c.order.business?.businessName ?? c.order.shipName, c.order.gstin ?? "", pos(c.order.shipState),
      CN_REASON_LABEL[c.reason] ?? c.reason, c.note ?? "", inr(s("taxablePaise")), inr(s("cgstPaise")), inr(s("sgstPaise")), inr(s("igstPaise")), inr(s("taxPaise")), inr(c.totalPaise),
      s("qty"), returnNumber, c.createdBy,
    ];
  });
  return { header, rows };
}
