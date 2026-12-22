"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { dayIsOpen, dayStart, getBooksSetting, loadAccounts, loadEntries, stockValueFromBatches, sysCodes } from "@/lib/finance/books";
import { GROUPS, VOUCHER_TYPES, expenseLines, isVoucherType, matchStatement, parseStatement, voucherNumber, voucherProblem, type Nature, type VoucherType } from "@/lib/finance/booksRules";
import { readSheetFile } from "@/lib/core/sheetFile";
import { istDay } from "@/lib/finance/reports";
import { homeState } from "@/lib/finance/tax";
import { validateGstin } from "@/lib/finance/gstin";

export type BooksResult = { error?: string; ok?: boolean; message?: string; at?: number } | undefined;

async function guard(adminOnly = false) {
  const u = await requireStaff("books");
  if (!u) throw new Error("You don't have access to Accounts.");
  if (u.mustChangePassword) throw new Error("Set your own password first.");
  if (adminOnly && u.role !== "ADMIN") throw new Error("Only an admin can change this.");
  return u;
}

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
/** Vouchers are dated at noon Indian time, so the day never slips across midnight. */
const noon = (day: string) => new Date(Date.parse(`${day}T12:00:00+05:30`));
/** "1,234.50" → 123450 paise; NaN for anything that isn't an amount. */
const money = (raw: string) => {
  const t = raw.replace(/[₹,\s]/g, "");
  if (!t) return 0;
  return /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : NaN;
};
const done = (message: string): BooksResult => ({ ok: true, message, at: Date.now() });
const fail = (e: unknown): BooksResult => ({ error: e instanceof Error ? e.message : "Something went wrong. Please try again." });
const refresh = () => revalidatePath("/admin/books", "layout");

/* ---------------- Vouchers ---------------- */

async function nextNumber(type: VoucherType) {
  const last = await db.voucher.findFirst({ where: { type }, orderBy: { createdAt: "desc" }, select: { number: true } });
  const n = last ? Number(last.number.split("-").pop()) || 0 : 0;
  return voucherNumber(type, n + 1);
}

type LineIn = { accountId: string; debitPaise: number; creditPaise: number; party: string | null; note: string | null };

async function createVoucher(type: VoucherType, day: string, data: { narration: string; reference: string | null; partyName: string | null; partyGstin: string | null }, lines: LineIn[], actor: string) {
  const ids = [...new Set(lines.map((l) => l.accountId))];
  const accounts = await db.ledgerAccount.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, isActive: true } });
  if (accounts.length !== ids.length) throw new Error("Choose an account on every line.");
  if (accounts.some((a) => !a.isActive)) throw new Error("One of the accounts is switched off. Switch it on in Chart of accounts first.");
  const problem = voucherProblem(lines.map((l) => ({ account: l.accountId, debit: l.debitPaise, credit: l.creditPaise })));
  if (problem) throw new Error(problem);
  for (let i = 0; ; i++) {
    try {
      return await db.voucher.create({
        data: { number: await nextNumber(type), type, date: noon(day), ...data, createdBy: actor, lines: { create: lines.filter((l) => l.debitPaise || l.creditPaise) } },
      });
    } catch (e) {
      if (i >= 3 || !(e instanceof Error) || !/Unique constraint/i.test(e.message)) throw e;
    }
  }
}

/**
 * One form for every voucher type. EXPENSE: expense account, amount before GST, GST rate, paid from
 * (bank / cash / owed to the supplier). PAYMENT / RECEIPT / CONTRA: from, to and amount. JOURNAL: lines.
 */
export async function saveVoucher(_: BooksResult, fd: FormData): Promise<BooksResult> {
  let id: string;
  try {
    const u = await guard();
    const type = str(fd, "type");
    if (!isVoucherType(type)) return { error: "Choose a voucher type." };
    const day = str(fd, "date");
    if (!isDay(day)) return { error: "Enter the date." };
    const closed = await dayIsOpen(day);
    if (closed) return { error: closed };
    const narration = str(fd, "narration").slice(0, 300);
    const reference = str(fd, "reference").slice(0, 80) || null;
    const partyName = str(fd, "partyName").slice(0, 120) || null;
    const partyGstin = str(fd, "partyGstin").toUpperCase() || null;
    if (partyGstin) {
      const g = validateGstin(partyGstin);
      if (!g.ok) return { error: g.error };
    }
    const accounts = await loadAccounts();
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const codes = await sysCodes();
    const idOf = (code: string) => accounts.find((a) => a.code === code)!.id;
    let lines: LineIn[] = [];

    if (type === "EXPENSE") {
      const expense = byId.get(str(fd, "expenseAccount"));
      if (!expense || (expense.nature !== "EXPENSE" && expense.nature !== "ASSET")) return { error: "Choose what the expense was for." };
      const amount = money(str(fd, "amount"));
      if (!(amount > 0)) return { error: "Enter the amount before GST (numbers only, up to 2 decimals)." };
      const rate = Number(str(fd, "gstRate") || 0);
      if (![0, 5, 12, 18, 28].includes(rate)) return { error: "Choose the GST rate on the bill." };
      const paidFromId = str(fd, "paidFrom");
      const paidFrom = paidFromId === "OWED" ? accounts.find((a) => a.systemKey === "suppliers")! : byId.get(paidFromId);
      if (!paidFrom) return { error: "Choose how it was paid." };
      if (paidFromId === "OWED" && !partyName) return { error: "Enter the supplier's name (it's owed to them)." };
      const supplierState = str(fd, "supplierState") || homeState();
      const itc = rate > 0 && fd.get("itc") === "on" && !!partyGstin;
      const e = expenseLines({ expense: expense.code, taxable: amount, gstRatePct: rate, intra: supplierState.toLowerCase() === homeState().toLowerCase(), itcEligible: itc, paidFrom: paidFrom.code, party: paidFromId === "OWED" ? partyName : null, codes: { cgst: codes.inputCgst, sgst: codes.inputSgst, igst: codes.inputIgst } });
      lines = e.lines.map((l) => ({ accountId: idOf(l.account), debitPaise: l.debit, creditPaise: l.credit, party: l.party ?? null, note: null }));
      if (!narration) fd.set("narration", expense.name);
    } else if (type === "JOURNAL") {
      const acc = fd.getAll("lineAccount").map(String), dr = fd.getAll("lineDebit").map(String), cr = fd.getAll("lineCredit").map(String), party = fd.getAll("lineParty").map(String);
      lines = acc.map((a, i) => ({ accountId: a, debitPaise: money(dr[i] ?? ""), creditPaise: money(cr[i] ?? ""), party: (party[i] ?? "").trim().slice(0, 120) || null, note: null })).filter((l) => l.accountId && (l.debitPaise || l.creditPaise));
      if (lines.some((l) => !Number.isFinite(l.debitPaise) || !Number.isFinite(l.creditPaise))) return { error: "Amounts must be numbers, up to 2 decimals." };
    } else {
      const amount = money(str(fd, "amount"));
      if (!(amount > 0)) return { error: "Enter the amount (numbers only, up to 2 decimals)." };
      const fromA = byId.get(str(fd, "fromAccount")), toA = byId.get(str(fd, "toAccount"));
      if (!fromA || !toA) return { error: type === "CONTRA" ? "Choose both accounts." : "Choose the account and the bank / cash account." };
      if (fromA.id === toA.id) return { error: "The two accounts must be different." };
      const partyOf = (a: typeof fromA) => (a.group === "Payables" || a.group === "Receivables" ? partyName : null);
      // Money goes from `fromA` to `toA`: Dr toA · Cr fromA.
      lines = [
        { accountId: toA.id, debitPaise: amount, creditPaise: 0, party: partyOf(toA), note: null },
        { accountId: fromA.id, debitPaise: 0, creditPaise: amount, party: partyOf(fromA), note: null },
      ];
    }
    const v = await createVoucher(type, day, { narration: str(fd, "narration").slice(0, 300) || VOUCHER_TYPES[type].label, reference, partyName, partyGstin }, lines, u.phone);
    await logActivity(u.phone, "books", `added ${VOUCHER_TYPES[type].label.toLowerCase()} voucher`, { target: v.number, targetId: v.id, detail: `₹${(lines.reduce((s, l) => s + l.debitPaise, 0) / 100).toFixed(2)}` });
    // From a bank statement line: mark it matched to this voucher.
    const lineId = str(fd, "statementLineId");
    if (lineId) await db.bankStatementLine.update({ where: { id: lineId }, data: { matchedKey: `voucher:${v.id}` } }).catch(() => {});
    id = v.id;
  } catch (e) {
    return fail(e);
  }
  refresh();
  redirect(str(fd, "back") || `/admin/books/vouchers/${id}`);
}

export async function cancelVoucher(_: BooksResult, fd: FormData): Promise<BooksResult> {
  try {
    const u = await guard();
    const v = await db.voucher.findUnique({ where: { id: str(fd, "id") } });
    if (!v || v.cancelledAt) return { error: "That voucher is already cancelled or gone." };
    const closed = await dayIsOpen(istDay(v.date));
    if (closed) return { error: closed };
    await db.voucher.update({ where: { id: v.id }, data: { cancelledAt: new Date(), cancelledBy: u.phone } });
    await db.bankStatementLine.updateMany({ where: { matchedKey: `voucher:${v.id}` }, data: { matchedKey: null } });
    await logActivity(u.phone, "books", "cancelled a voucher", { target: v.number, targetId: v.id, detail: str(fd, "reason").slice(0, 200) || undefined });
    refresh();
    return done("Cancelled. It stays in the list, marked cancelled, and no longer counts in the books.");
  } catch (e) {
    return fail(e);
  }
}

/* ---------------- Chart of accounts ---------------- */

export async function saveAccount(_: BooksResult, fd: FormData): Promise<BooksResult> {
  try {
    const u = await guard();
    const id = str(fd, "id");
    const name = str(fd, "name").slice(0, 80);
    if (name.length < 2) return { error: "Enter the account name." };
    const opening = str(fd, "opening") ? money(str(fd, "opening")) : 0;
    if (!Number.isFinite(opening) || opening < 0) return { error: "Opening balance must be 0 or more (choose debit or credit)." };
    const side = str(fd, "openingSide") === "CR" ? -1 : 1;
    const gstRaw = str(fd, "gstRatePct");
    const gstRatePct = gstRaw ? Number(gstRaw) : null;
    if (gstRatePct !== null && ![0, 5, 12, 18, 28].includes(gstRatePct)) return { error: "GST rate must be 0, 5, 12, 18 or 28." };
    const changesOpening = fd.has("opening");
    if (changesOpening) {
      const s = await getBooksSetting();
      if (s.lockDay) return { error: `The books are locked up to ${s.lockDay}; opening balances can't change. An admin can clear the lock in Settings.` };
    }
    if (id) {
      const a = await db.ledgerAccount.findUnique({ where: { id } });
      if (!a) return { error: "That account no longer exists." };
      if (a.systemKey === "openingDiff") return { error: "This account is worked out automatically." };
      const isActive = a.systemKey ? true : fd.get("isActive") === "on";
      await db.ledgerAccount.update({
        where: { id },
        data: { name, notes: str(fd, "notes").slice(0, 300) || null, gstRatePct, isActive, ...(changesOpening ? { openingPaise: side * opening } : {}) },
      });
      await logActivity(u.phone, "books", "updated an account", { target: `${a.code} ${name}`, targetId: id, detail: changesOpening ? `opening ₹${((side * opening) / 100).toFixed(2)}` : undefined });
    } else {
      const [nature, group] = (str(fd, "groupKey") || `${str(fd, "nature")}|${str(fd, "group")}`).split("|") as [Nature, string];
      if (!(nature in GROUPS) || !GROUPS[nature].includes(group)) return { error: "Choose the type and group." };
      const base = { ASSET: 1700, LIABILITY: 2500, EQUITY: 3200, INCOME: 4500, EXPENSE: 7000 }[nature];
      const taken = new Set((await db.ledgerAccount.findMany({ select: { code: true } })).map((a) => a.code));
      let code = base;
      while (taken.has(String(code))) code++;
      const a = await db.ledgerAccount.create({ data: { code: String(code), name, nature, group, gstRatePct, openingPaise: side * opening, notes: str(fd, "notes").slice(0, 300) || null } });
      await logActivity(u.phone, "books", "added an account", { target: `${a.code} ${a.name}`, targetId: a.id });
    }
    refresh();
    return done("Saved.");
  } catch (e) {
    return fail(e);
  }
}

/* ---------------- Settings and stock ---------------- */

export async function saveBooksSetting(_: BooksResult, fd: FormData): Promise<BooksResult> {
  try {
    const u = await guard(true);
    const start = str(fd, "startDate"), lock = str(fd, "lockDate");
    if (!isDay(start)) return { error: "Enter the start date." };
    if (lock && !isDay(lock)) return { error: "Enter a valid lock date, or leave it empty." };
    if (lock && lock < start) return { error: "The lock date can't be before the start date." };
    const data = { startDate: dayStart(start), lockDate: lock ? dayStart(lock) : null, updatedBy: u.phone };
    await db.booksSetting.upsert({ where: { id: "books" }, create: { id: "books", ...data }, update: data });
    await logActivity(u.phone, "books", "changed accounts settings", { detail: `start ${start}${lock ? `, locked to ${lock}` : ", no lock"}` });
    refresh();
    return done("Saved.");
  } catch (e) {
    return fail(e);
  }
}

export async function saveStockValue(_: BooksResult, fd: FormData): Promise<BooksResult> {
  try {
    const u = await guard();
    const day = str(fd, "date");
    if (!isDay(day)) return { error: "Enter the date." };
    const fromBatches = fd.get("source") === "BATCHES";
    let value: number;
    let note = str(fd, "note").slice(0, 200) || null;
    if (fromBatches) {
      if (day !== istDay(new Date())) return { error: "Batch costs give today's stock value only. For another day, enter the value." };
      const v = await stockValueFromBatches();
      value = v.value;
      if (v.missingUnits) note = `${note ? `${note} · ` : ""}${v.missingUnits} units had no cost and were left out`;
    } else {
      value = money(str(fd, "value"));
      if (!Number.isFinite(value) || value < 0) return { error: "Enter the stock value (₹, before GST)." };
    }
    await db.stockValue.upsert({ where: { date: dayStart(day) }, create: { date: dayStart(day), valuePaise: value, source: fromBatches ? "BATCHES" : "MANUAL", note, createdBy: u.phone }, update: { valuePaise: value, source: fromBatches ? "BATCHES" : "MANUAL", note, createdBy: u.phone } });
    await logActivity(u.phone, "books", "recorded closing stock", { detail: `${day}: ₹${(value / 100).toFixed(2)}` });
    refresh();
    return done(`Stock on ${day}: ₹${(value / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}${note ? ` (${note})` : ""}.`);
  } catch (e) {
    return fail(e);
  }
}

export async function deleteStockValue(fd: FormData) {
  const u = await guard();
  const v = await db.stockValue.delete({ where: { id: str(fd, "id") } }).catch(() => null);
  if (v) await logActivity(u.phone, "books", "removed a closing stock value", { detail: istDay(v.date) });
  refresh();
}

/* ---------------- Bank statements ---------------- */

export async function importStatement(_: BooksResult, fd: FormData): Promise<BooksResult> {
  try {
    const u = await guard();
    const account = await db.ledgerAccount.findUnique({ where: { id: str(fd, "accountId") } });
    if (!account || account.group !== "Bank & cash") return { error: "Choose the bank account." };
    const file = fd.get("file");
    if (!(file instanceof File) || !file.size) return { error: "Choose the statement file (Excel .xlsx or CSV)." };
    let rows: string[][];
    try {
      rows = await readSheetFile(file.name, await file.arrayBuffer());
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      return { error: code === "too_big" ? "That file is over 2 MB; download a shorter period." : code === "old_excel" ? "Old .xls files can't be read. Open it in Excel and save as .xlsx or CSV." : "That file couldn't be read. Use the bank's Excel (.xlsx) or CSV download." };
    }
    const parsed = parseStatement(rows);
    if (parsed.problem) return { error: parsed.problem };
    let added = 0, skipped = 0;
    for (const r of parsed.rows) {
      try {
        await db.bankStatementLine.create({ data: { accountId: account.id, date: noon(r.date), description: r.description, reference: r.reference, amountPaise: r.amount, importedBy: u.phone } });
        added++;
      } catch {
        skipped++; // already imported
      }
    }
    const matched = await autoMatch(account.id);
    await logActivity(u.phone, "books", "imported a bank statement", { target: account.name, detail: `${added} lines, ${skipped} already there, ${matched} matched` });
    refresh();
    return done(`${added} line${added === 1 ? "" : "s"} added${skipped ? `, ${skipped} already imported` : ""}. ${matched} matched to the books automatically.`);
  } catch (e) {
    return fail(e);
  }
}

/** Matches unmatched statement lines of an account to its ledger entries (same amount, within 4 days). */
async function autoMatch(accountId: string) {
  const account = await db.ledgerAccount.findUniqueOrThrow({ where: { id: accountId } });
  const lines = await db.bankStatementLine.findMany({ where: { accountId, matchedKey: null } });
  if (!lines.length) return 0;
  const taken = new Set((await db.bankStatementLine.findMany({ where: { accountId, matchedKey: { not: null } }, select: { matchedKey: true } })).map((l) => l.matchedKey!));
  const latest = lines.reduce((m, l) => (l.date > m ? l.date : m), lines[0].date);
  const entries = await loadEntries(new Date(+latest + 5 * 86_400_000));
  const candidates = entries.flatMap((e) => {
    if (taken.has(e.key)) return [];
    const amount = e.lines.filter((l) => l.account === account.code).reduce((s, l) => s + l.debit - l.credit, 0);
    return amount ? [{ key: e.key, date: e.date, amount }] : [];
  });
  const found = matchStatement(lines, candidates);
  for (const [id, key] of found) await db.bankStatementLine.update({ where: { id }, data: { matchedKey: key } });
  return found.size;
}

export async function rematchStatement(_: BooksResult, fd: FormData): Promise<BooksResult> {
  try {
    await guard();
    const n = await autoMatch(str(fd, "accountId"));
    refresh();
    return done(`${n} more line${n === 1 ? "" : "s"} matched.`);
  } catch (e) {
    return fail(e);
  }
}

export async function setStatementMatch(fd: FormData) {
  await guard();
  const id = str(fd, "id");
  const key = str(fd, "key");
  await db.bankStatementLine.update({ where: { id }, data: { matchedKey: key || null } });
  refresh();
}

export async function deleteStatementLine(fd: FormData) {
  const u = await guard();
  const line = await db.bankStatementLine.findUnique({ where: { id: str(fd, "id") } });
  await db.bankStatementLine.deleteMany({ where: { id: str(fd, "id") } });
  if (line) await logActivity(u.phone, "books", "deleted a bank statement line", { targetId: line.id, detail: `${line.date.toISOString().slice(0, 10)} ₹${(line.amountPaise / 100).toFixed(2)} ${line.description.slice(0, 80)}` });
  refresh();
}
