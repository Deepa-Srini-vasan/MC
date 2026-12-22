/**
 * Accounts (books) rules — pure, tested in booksRules.test.ts. The database side is src/lib/finance/books.ts.
 *
 * Signs: an amount on an account is "debit positive" (assets and expenses normally positive,
 * liabilities, equity and income normally negative). Money is integer paise.
 */

export type Nature = "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE";
export const NATURE_LABEL: Record<Nature, string> = { ASSET: "Assets", LIABILITY: "Liabilities", EQUITY: "Capital & reserves", INCOME: "Income", EXPENSE: "Expenses" };

/** Groups per nature, in the order reports show them. */
export const GROUPS: Record<Nature, string[]> = {
  ASSET: ["Bank & cash", "Money on the way", "Receivables", "Stock", "Duties & taxes (input)", "Current assets", "Fixed assets"],
  LIABILITY: ["Payables", "Duties & taxes", "Customer balances", "Current liabilities", "Loans"],
  EQUITY: ["Capital & reserves"],
  INCOME: ["Sales", "Other income"],
  EXPENSE: ["Direct expenses", "Indirect expenses"],
};

export type SysKey =
  | "bank" | "cash" | "gatewayClearing" | "codCourier" | "customers" | "businessCustomers" | "stock"
  | "inputCgst" | "inputSgst" | "inputIgst"
  | "suppliers" | "outputCgst" | "outputSgst" | "outputIgst" | "walletLiability"
  | "capital" | "openingDiff"
  | "sales" | "shippingIncome" | "giftWrapIncome" | "roundOff" | "otherIncome"
  | "purchases" | "freightInward" | "gatewayCharges" | "discounts";

export type AccountDef = { code: string; name: string; nature: Nature; group: string; systemKey?: SysKey; gstRatePct?: number };

/** Accounts the automatic posting needs. Names can be changed in the admin; codes and keys can't. */
export const SYSTEM_ACCOUNTS: AccountDef[] = [
  { code: "1000", name: "Bank account", nature: "ASSET", group: "Bank & cash", systemKey: "bank" },
  { code: "1010", name: "Cash in hand", nature: "ASSET", group: "Bank & cash", systemKey: "cash" },
  { code: "1100", name: "Razorpay / gateway (to be settled)", nature: "ASSET", group: "Money on the way", systemKey: "gatewayClearing" },
  { code: "1110", name: "COD with courier / riders", nature: "ASSET", group: "Money on the way", systemKey: "codCourier" },
  { code: "1200", name: "Store customers", nature: "ASSET", group: "Receivables", systemKey: "customers" },
  { code: "1210", name: "Business customers (B2B)", nature: "ASSET", group: "Receivables", systemKey: "businessCustomers" },
  { code: "1300", name: "Stock (opening / closing)", nature: "ASSET", group: "Stock", systemKey: "stock" },
  { code: "1400", name: "Input CGST", nature: "ASSET", group: "Duties & taxes (input)", systemKey: "inputCgst" },
  { code: "1401", name: "Input SGST", nature: "ASSET", group: "Duties & taxes (input)", systemKey: "inputSgst" },
  { code: "1402", name: "Input IGST", nature: "ASSET", group: "Duties & taxes (input)", systemKey: "inputIgst" },
  { code: "2000", name: "Suppliers", nature: "LIABILITY", group: "Payables", systemKey: "suppliers" },
  { code: "2100", name: "Output CGST", nature: "LIABILITY", group: "Duties & taxes", systemKey: "outputCgst" },
  { code: "2101", name: "Output SGST", nature: "LIABILITY", group: "Duties & taxes", systemKey: "outputSgst" },
  { code: "2102", name: "Output IGST", nature: "LIABILITY", group: "Duties & taxes", systemKey: "outputIgst" },
  { code: "2200", name: "Customer wallets & gift cards", nature: "LIABILITY", group: "Customer balances", systemKey: "walletLiability" },
  { code: "3000", name: "Capital account", nature: "EQUITY", group: "Capital & reserves", systemKey: "capital" },
  { code: "3900", name: "Opening balance difference", nature: "EQUITY", group: "Capital & reserves", systemKey: "openingDiff" },
  { code: "4000", name: "Sales (goods)", nature: "INCOME", group: "Sales", systemKey: "sales" },
  { code: "4010", name: "Shipping & COD charges", nature: "INCOME", group: "Sales", systemKey: "shippingIncome" },
  { code: "4020", name: "Gift wrap charges", nature: "INCOME", group: "Sales", systemKey: "giftWrapIncome" },
  { code: "4800", name: "Other income", nature: "INCOME", group: "Other income", systemKey: "otherIncome" },
  { code: "4900", name: "Round off", nature: "INCOME", group: "Other income", systemKey: "roundOff" },
  { code: "5000", name: "Purchases", nature: "EXPENSE", group: "Direct expenses", systemKey: "purchases" },
  { code: "5010", name: "Freight inward", nature: "EXPENSE", group: "Direct expenses", systemKey: "freightInward" },
  { code: "6100", name: "Payment gateway charges", nature: "EXPENSE", group: "Indirect expenses", systemKey: "gatewayCharges", gstRatePct: 18 },
  { code: "6200", name: "Discounts & goodwill (wallet, gift cards)", nature: "EXPENSE", group: "Indirect expenses", systemKey: "discounts" },
];

/** Starter accounts staff can rename, switch off or add to. */
export const STARTER_ACCOUNTS: AccountDef[] = [
  { code: "1020", name: "Petty cash", nature: "ASSET", group: "Bank & cash" },
  { code: "1500", name: "Advances & deposits", nature: "ASSET", group: "Current assets" },
  { code: "1600", name: "Machinery & equipment", nature: "ASSET", group: "Fixed assets" },
  { code: "1610", name: "Furniture & fittings", nature: "ASSET", group: "Fixed assets" },
  { code: "1620", name: "Computers", nature: "ASSET", group: "Fixed assets" },
  { code: "2300", name: "Salary payable", nature: "LIABILITY", group: "Current liabilities" },
  { code: "2310", name: "TDS payable", nature: "LIABILITY", group: "Duties & taxes" },
  { code: "2400", name: "Loans", nature: "LIABILITY", group: "Loans" },
  { code: "3100", name: "Drawings", nature: "EQUITY", group: "Capital & reserves" },
  { code: "5020", name: "Packaging material", nature: "EXPENSE", group: "Direct expenses", gstRatePct: 18 },
  { code: "5030", name: "Manufacturing / job work", nature: "EXPENSE", group: "Direct expenses", gstRatePct: 5 },
  { code: "6000", name: "Salaries & wages", nature: "EXPENSE", group: "Indirect expenses" },
  { code: "6010", name: "Rent", nature: "EXPENSE", group: "Indirect expenses", gstRatePct: 18 },
  { code: "6020", name: "Electricity", nature: "EXPENSE", group: "Indirect expenses" },
  { code: "6030", name: "Courier & delivery charges", nature: "EXPENSE", group: "Indirect expenses", gstRatePct: 18 },
  { code: "6040", name: "Marketing & advertising", nature: "EXPENSE", group: "Indirect expenses", gstRatePct: 18 },
  { code: "6050", name: "Office expenses", nature: "EXPENSE", group: "Indirect expenses" },
  { code: "6060", name: "Bank charges", nature: "EXPENSE", group: "Indirect expenses", gstRatePct: 18 },
  { code: "6070", name: "Professional fees", nature: "EXPENSE", group: "Indirect expenses", gstRatePct: 18 },
  { code: "6080", name: "Repairs & maintenance", nature: "EXPENSE", group: "Indirect expenses" },
  { code: "6090", name: "Travel & conveyance", nature: "EXPENSE", group: "Indirect expenses" },
  { code: "6110", name: "Telephone & internet", nature: "EXPENSE", group: "Indirect expenses", gstRatePct: 18 },
  { code: "6120", name: "Software & subscriptions", nature: "EXPENSE", group: "Indirect expenses", gstRatePct: 18 },
  { code: "6900", name: "Miscellaneous expenses", nature: "EXPENSE", group: "Indirect expenses" },
];

export type VoucherType = "EXPENSE" | "PAYMENT" | "RECEIPT" | "CONTRA" | "JOURNAL";
export const VOUCHER_TYPES: Record<VoucherType, { label: string; prefix: string; help: string }> = {
  EXPENSE: { label: "Expense", prefix: "EXP", help: "A bill or expense: rent, salary, packaging, ads… paid now or owed to a supplier." },
  PAYMENT: { label: "Payment", prefix: "PMT", help: "Money paid out that isn't an expense: GST paid, loan repaid, advance given, drawings." },
  RECEIPT: { label: "Receipt", prefix: "RCT", help: "Money received that isn't from an order: capital brought in, a loan, interest, a refund from a supplier." },
  CONTRA: { label: "Contra (bank ↔ cash)", prefix: "CON", help: "Moving money between your own bank and cash accounts, or courier COD paid into the bank." },
  JOURNAL: { label: "Journal", prefix: "JV", help: "Any other adjustment, with debit and credit lines that add up." },
};
export const isVoucherType = (s: string): s is VoucherType => s in VOUCHER_TYPES;
export const voucherNumber = (type: VoucherType, n: number) => `${VOUCHER_TYPES[type].prefix}-${String(n).padStart(4, "0")}`;

/* ---------------- Entries ---------------- */

export type EntryLine = { account: string; debit: number; credit: number; party?: string | null; note?: string | null };
export type Entry = { key: string; date: Date; type: string; number: string; narration: string; href?: string; lines: EntryLine[] };

export const ENTRY_TYPE_LABEL: Record<string, string> = {
  SALE: "Sale invoice", CREDIT_NOTE: "Credit note", GATEWAY_RECEIPT: "Online payment", GATEWAY_REFUND: "Online refund", SETTLEMENT: "Gateway payout",
  B2B_RECEIPT: "Business payment", COD_COLLECTED: "COD collected", WALLET: "Wallet", GIFT_CARD: "Gift card", PURCHASE: "Purchase bill", SUPPLIER_PAYMENT: "Supplier payment",
  EXPENSE: "Expense", PAYMENT: "Payment", RECEIPT: "Receipt", CONTRA: "Contra", JOURNAL: "Journal",
};

/** Builds a balanced entry from debit and credit legs, dropping zero legs. Throws if it doesn't balance. */
export function entry(base: Omit<Entry, "lines">, legs: ([account: string, amount: number, party?: string | null] | null | false)[]): Entry {
  const lines: EntryLine[] = [];
  for (const leg of legs) {
    if (!leg) continue;
    const [account, amount, party] = leg;
    if (!amount) continue;
    lines.push(amount > 0 ? { account, debit: amount, credit: 0, party: party ?? null } : { account, debit: 0, credit: -amount, party: party ?? null });
  }
  const dr = lines.reduce((s, l) => s + l.debit, 0), cr = lines.reduce((s, l) => s + l.credit, 0);
  if (dr !== cr) throw new Error(`Entry ${base.number} doesn't balance: debit ${dr}, credit ${cr}`);
  return { ...base, lines };
}

/** Problems with manual voucher lines, or null. */
export function voucherProblem(lines: { account: string; debit: number; credit: number }[]): string | null {
  const used = lines.filter((l) => l.debit || l.credit);
  if (used.length < 2) return "A voucher needs at least two lines (one debit, one credit).";
  for (const l of used) {
    if (!l.account) return "Choose an account on every line.";
    if (!Number.isInteger(l.debit) || !Number.isInteger(l.credit) || l.debit < 0 || l.credit < 0) return "Amounts must be positive, up to 2 decimals.";
    if (l.debit && l.credit) return "A line is either a debit or a credit, not both.";
  }
  const dr = used.reduce((s, l) => s + l.debit, 0), cr = used.reduce((s, l) => s + l.credit, 0);
  if (dr !== cr) return `Debits (₹${(dr / 100).toFixed(2)}) and credits (₹${(cr / 100).toFixed(2)}) must be equal.`;
  if (!dr) return "Enter the amounts.";
  return null;
}

/** GST split of a tax amount: CGST + SGST within the home state, IGST otherwise. */
export function gstSplit(tax: number, intra: boolean) {
  if (!intra) return { cgst: 0, sgst: 0, igst: tax };
  const cgst = Math.floor(tax / 2);
  return { cgst, sgst: tax - cgst, igst: 0 };
}

/** An expense bill: taxable amount + GST → lines for the voucher. `paidFrom` is the bank/cash account, or the supplier account when owed. */
export function expenseLines(p: { expense: string; taxable: number; gstRatePct: number; intra: boolean; itcEligible: boolean; paidFrom: string; party?: string | null; codes: { cgst: string; sgst: string; igst: string } }) {
  const tax = Math.round((p.taxable * p.gstRatePct) / 100);
  const g = gstSplit(tax, p.intra);
  const total = p.taxable + tax;
  const legs: EntryLine[] = [];
  // GST not claimable (no GSTIN on the bill, blocked credit) is part of the cost.
  legs.push({ account: p.expense, debit: p.itcEligible ? p.taxable : total, credit: 0 });
  if (p.itcEligible) {
    if (g.cgst) legs.push({ account: p.codes.cgst, debit: g.cgst, credit: 0 });
    if (g.sgst) legs.push({ account: p.codes.sgst, debit: g.sgst, credit: 0 });
    if (g.igst) legs.push({ account: p.codes.igst, debit: g.igst, credit: 0 });
  }
  legs.push({ account: p.paidFrom, debit: 0, credit: total, party: p.party ?? null });
  return { lines: legs, tax, total };
}

/* ---------------- Balances and reports ---------------- */

export type AccountRow = { code: string; name: string; nature: Nature; group: string; openingPaise: number; systemKey?: string | null };
export type Movement = { opening: number; debit: number; credit: number; closing: number };

/**
 * Balances per account: opening = account opening + entries before `from`; movement in [from, to].
 * Entries are expected to be on or after the books start.
 */
export function balances(accounts: AccountRow[], entries: Entry[], from: Date, to: Date) {
  const m = new Map<string, Movement>(accounts.map((a) => [a.code, { opening: a.openingPaise, debit: 0, credit: 0, closing: 0 }]));
  for (const e of entries) {
    if (e.date > to) continue;
    for (const l of e.lines) {
      const b = m.get(l.account) ?? m.set(l.account, { opening: 0, debit: 0, credit: 0, closing: 0 }).get(l.account)!;
      if (e.date < from) b.opening += l.debit - l.credit;
      else { b.debit += l.debit; b.credit += l.credit; }
    }
  }
  for (const b of m.values()) b.closing = b.opening + b.debit - b.credit;
  return m;
}

export type Stock = { opening: number; closing: number };

/**
 * Profit and loss for a period (periodic stock): income − (opening stock + direct expenses − closing stock) − indirect expenses.
 * Income and expenses use the movement in the period only.
 */
export function profitAndLoss(accounts: AccountRow[], bal: Map<string, Movement>, stock: Stock) {
  const rows = (nature: Nature, group?: string) =>
    accounts
      .filter((a) => a.nature === nature && (!group || a.group === group))
      .map((a) => {
        const b = bal.get(a.code);
        const net = b ? b.debit - b.credit : 0;
        return { code: a.code, name: a.name, group: a.group, amount: nature === "INCOME" ? -net : net };
      })
      .filter((r) => r.amount !== 0);
  const sum = (rs: { amount: number }[]) => rs.reduce((s, r) => s + r.amount, 0);
  const income = rows("INCOME");
  const sales = income.filter((r) => r.group === "Sales");
  const other = income.filter((r) => r.group !== "Sales");
  const direct = rows("EXPENSE", "Direct expenses");
  const indirect = rows("EXPENSE").filter((r) => r.group !== "Direct expenses");
  const cogs = stock.opening + sum(direct) - stock.closing;
  const grossProfit = sum(sales) - cogs;
  const netProfit = grossProfit + sum(other) - sum(indirect);
  return { sales, other, direct, indirect, stock, cogs, totalSales: sum(sales), totalOther: sum(other), totalIndirect: sum(indirect), grossProfit, netProfit };
}

/**
 * Balance sheet on a day. `bal` must be balances from the books start to that day (closing column).
 * Profit to date = income − expenses since the start + (closing stock − opening stock); stock is shown at its closing value.
 */
export function balanceSheet(accounts: AccountRow[], bal: Map<string, Movement>, stock: Stock) {
  const closing = (code: string) => bal.get(code)?.closing ?? 0;
  let profit = 0;
  for (const a of accounts) if (a.nature === "INCOME" || a.nature === "EXPENSE") profit -= closing(a.code) - a.openingPaise;
  // Income/expense opening balances (if anyone entered them) belong to earlier years: part of reserves.
  const earlier = -accounts.filter((a) => a.nature === "INCOME" || a.nature === "EXPENSE").reduce((s, a) => s + a.openingPaise, 0);
  profit += stock.closing - stock.opening;
  const side = (natures: Nature[], sign: 1 | -1) =>
    accounts
      .filter((a) => natures.includes(a.nature))
      .map((a) => ({ code: a.code, name: a.name, group: a.group, nature: a.nature, amount: sign * (a.systemKey === "stock" ? stock.closing : closing(a.code)) }))
      .filter((r) => r.amount !== 0);
  const assets = side(["ASSET"], 1);
  const liabilities = side(["LIABILITY"], -1);
  const equity = side(["EQUITY"], -1);
  if (earlier) equity.push({ code: "", name: "Reserves (earlier years)", group: "Capital & reserves", nature: "EQUITY", amount: earlier });
  equity.push({ code: "", name: "Profit & loss to date", group: "Capital & reserves", nature: "EQUITY", amount: profit });
  const sum = (rs: { amount: number }[]) => rs.reduce((s, r) => s + r.amount, 0);
  const totalAssets = sum(assets), totalLiabilities = sum(liabilities) + sum(equity);
  return { assets, liabilities, equity, totalAssets, totalLiabilities, difference: totalAssets - totalLiabilities };
}

/** Opening balances must balance (total debit = total credit). Returns the difference to post to "Opening balance difference". */
export const openingDifference = (accounts: { openingPaise: number; systemKey?: string | null }[]) =>
  0 - accounts.filter((a) => a.systemKey !== "openingDiff").reduce((s, a) => s + a.openingPaise, 0) || 0;

/** A ledger (account statement) with a running balance. */
export function ledger(code: string, entries: Entry[], opening: number, from: Date, to: Date, party?: string | null) {
  let bal = opening;
  const rows: { key: string; date: Date; number: string; type: string; narration: string; href?: string; party: string | null; debit: number; credit: number; balance: number }[] = [];
  for (const e of entries) {
    if (e.date < from || e.date > to) continue;
    for (const l of e.lines) {
      if (l.account !== code || (party !== undefined && party !== null && (l.party ?? null) !== party)) continue;
      bal += l.debit - l.credit;
      rows.push({ key: e.key, date: e.date, number: e.number, type: e.type, narration: e.narration, href: e.href, party: l.party ?? null, debit: l.debit, credit: l.credit, balance: bal });
    }
  }
  return { opening, rows, closing: bal, debit: rows.reduce((s, r) => s + r.debit, 0), credit: rows.reduce((s, r) => s + r.credit, 0) };
}

/** Opening balance of an account's sub-ledger (one party) from entries before `from`. */
export function partyOpening(code: string, party: string, entries: Entry[], from: Date) {
  let b = 0;
  for (const e of entries) if (e.date < from) for (const l of e.lines) if (l.account === code && l.party === party) b += l.debit - l.credit;
  return b;
}

/** Balances per party on a payable/receivable account (closing on `to`). */
export function partyBalances(code: string, entries: Entry[], to: Date) {
  const m = new Map<string, number>();
  for (const e of entries) {
    if (e.date > to) continue;
    for (const l of e.lines) if (l.account === code) m.set(l.party ?? "(no name)", (m.get(l.party ?? "(no name)") ?? 0) + l.debit - l.credit);
  }
  return [...m.entries()].map(([party, balance]) => ({ party, balance })).filter((r) => r.balance !== 0).sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
}

/** GST for a period from the tax accounts: output (collected) − input (paid) = payable. */
export function gstSummary(bal: Map<string, Movement>, codes: Record<"outputCgst" | "outputSgst" | "outputIgst" | "inputCgst" | "inputSgst" | "inputIgst", string>) {
  const out = (c: string) => { const b = bal.get(c); return b ? b.credit - b.debit : 0; };
  const inp = (c: string) => { const b = bal.get(c); return b ? b.debit - b.credit : 0; };
  const rows = (["Cgst", "Sgst", "Igst"] as const).map((k) => {
    const output = out(codes[`output${k}`]), input = inp(codes[`input${k}`]);
    return { tax: k.toUpperCase(), output, input, net: output - input };
  });
  return { rows, output: rows.reduce((s, r) => s + r.output, 0), input: rows.reduce((s, r) => s + r.input, 0), net: rows.reduce((s, r) => s + r.net, 0) };
}

/* ---------------- Bank statement ---------------- */

const num = (s: string) => {
  const t = s.replace(/[₹,\s]/g, "").replace(/^\((.*)\)$/, "-$1");
  if (!t || !/^-?\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
};

/** "15/12/2026", "15-12-2026", "2026-12-15", "15 Dec 2026", "15-Dec-26" or an Excel day number → yyyy-mm-dd. */
export function statementDate(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{5}(\.\d+)?$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86_400_000).toISOString().slice(0, 10);
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s);
  if (m) return iso(year(m[3]), +m[2], +m[1]);
  m = /^(\d{1,2})[\s-]([A-Za-z]{3})[A-Za-z]*[\s-](\d{2,4})$/.exec(s);
  if (m) {
    const mon = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(m[2].toLowerCase()) + 1;
    return mon ? iso(year(m[3]), mon, +m[1]) : null;
  }
  return null;
}
const year = (y: string) => (y.length === 2 ? 2000 + +y : +y);
function iso(y: number, mo: number, d: number) {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : null;
}

export type StatementRow = { date: string; description: string; reference: string | null; amount: number };

/**
 * Reads bank statement rows (from CSV / Excel): finds the date, narration, reference and either
 * separate withdrawal/deposit columns or one amount column (with Dr/Cr or a sign). Skips rows without a date.
 */
export function parseStatement(rows: string[][]): { rows: StatementRow[]; problem: string | null } {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  const headIdx = rows.findIndex((r) => r.some((c) => /date/i.test(c)) && r.some((c) => /withdraw|debit|deposit|credit|amount/i.test(c)));
  if (headIdx < 0) return { rows: [], problem: "Couldn't find the heading row (Date, Narration, Withdrawal/Debit, Deposit/Credit or Amount)." };
  const h = rows[headIdx].map(norm);
  const col = (re: RegExp, not?: RegExp) => h.findIndex((c) => re.test(c) && !(not && not.test(c)));
  const dateC = col(/^(txn|transaction|value)?date$|^date/, /value/) >= 0 ? col(/^(txn|transaction|value)?date$|^date/, /value/) : col(/date/);
  const descC = col(/narration|description|particulars|remarks|details/);
  const refC = col(/ref|chq|cheque|utr/);
  const outC = col(/withdraw|debit|dr$/, /^(cr|credit)/);
  const inC = col(/deposit|credit|cr$/, /debitcard/);
  const amtC = col(/^amount|amt/);
  const typeC = col(/^(drcr|crdr|type)$/);
  if (dateC < 0 || (amtC < 0 && (outC < 0 || inC < 0))) return { rows: [], problem: "The file needs a Date column and Withdrawal + Deposit columns (or one Amount column)." };
  const out: StatementRow[] = [];
  for (const r of rows.slice(headIdx + 1)) {
    const date = statementDate(r[dateC] ?? "");
    if (!date) continue;
    let amount: number | null = null;
    if (outC >= 0 && inC >= 0 && (r[outC]?.trim() || r[inC]?.trim())) {
      const w = num(r[outC] ?? "") ?? 0, d = num(r[inC] ?? "") ?? 0;
      amount = d - w;
    } else if (amtC >= 0) {
      const a = num(r[amtC] ?? "");
      if (a !== null) amount = typeC >= 0 && /^d/i.test((r[typeC] ?? "").trim()) ? -Math.abs(a) : typeC >= 0 && /^c/i.test((r[typeC] ?? "").trim()) ? Math.abs(a) : a;
    }
    if (!amount) continue;
    out.push({ date, description: (descC >= 0 ? r[descC] : "")?.trim().slice(0, 300) || "(no narration)", reference: refC >= 0 ? r[refC]?.trim().slice(0, 80) || null : null, amount });
  }
  return { rows: out, problem: out.length ? null : "No transactions found under the heading row." };
}

/**
 * Suggests a ledger entry for each statement line: same amount (money in = debit to the bank), within
 * `days` days, each entry used once. Closest date wins.
 */
export function matchStatement(lines: { id: string; date: Date; amountPaise: number }[], candidates: { key: string; date: Date; amount: number }[], days = 4) {
  const used = new Set<string>();
  const out = new Map<string, string>();
  for (const l of [...lines].sort((a, b) => +a.date - +b.date)) {
    let best: { key: string; gap: number } | null = null;
    for (const c of candidates) {
      if (used.has(c.key) || c.amount !== l.amountPaise) continue;
      const gap = Math.abs(+c.date - +l.date) / 86_400_000;
      if (gap <= days && (!best || gap < best.gap)) best = { key: c.key, gap };
    }
    if (best) { used.add(best.key); out.set(l.id, best.key); }
  }
  return out;
}
