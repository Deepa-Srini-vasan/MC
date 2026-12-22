import { loadAccounts, loadEntries, getBooksSetting, stockFor, sysCodes, dayStart, dayEnd, type BookAccount } from "@/lib/finance/books";
import {
  balances, profitAndLoss, balanceSheet, ledger, partyBalances, partyOpening, gstSummary, GROUPS, NATURE_LABEL, ENTRY_TYPE_LABEL, type Nature,
} from "@/lib/finance/booksRules";
import { istDay } from "@/lib/finance/reports";
import type { Sheet } from "@/lib/core/xlsxWrite";

/**
 * Accounts reports. Each builds one table used both on screen and in the Excel download.
 * Amount cells are paise (numbers); the Excel export turns them into rupees.
 */
export type Cell = string | number | null;
export type Row = { cells: Cell[]; bold?: boolean; indent?: boolean; href?: string; muted?: boolean };
export type Table = { title: string; subtitle: string; head: string[]; money: number[]; rows: Row[]; note?: string };

export const REPORTS = {
  "profit-loss": "Profit & loss",
  "balance-sheet": "Balance sheet",
  "trial-balance": "Trial balance",
  ledger: "Account ledger",
  "day-book": "Day book",
  gst: "GST payable",
  parties: "Who owes / whom we owe",
} as const;
export type ReportKind = keyof typeof REPORTS;
export const isReportKind = (s: string): s is ReportKind => s in REPORTS;

const fmt = (day: string) => new Date(`${day}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/** Financial year (April–March) containing a day. */
export function fyOf(day: string) {
  const [y, m] = day.split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return { from: `${start}-04-01`, to: `${start + 1}-03-31`, label: `FY ${start}-${String(start + 1).slice(2)}` };
}

export async function periodFrom(sp: Record<string, string | undefined>) {
  const s = await getBooksSetting();
  const today = istDay(new Date());
  const ok = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : undefined);
  const fy = fyOf(today);
  let from = ok(sp.from) ?? (fy.from < s.startDay ? s.startDay : fy.from);
  const to = ok(sp.to) ?? (fy.to > today ? today : fy.to);
  if (from < s.startDay) from = s.startDay;
  return { from, to: to < from ? from : to, startDay: s.startDay };
}

const groupOrder = (n: Nature, g: string) => { const i = GROUPS[n].indexOf(g); return i < 0 ? 99 : i; };

function grouped<T extends { group: string; amount: number; name: string; code: string }>(items: T[], nature: Nature, link: (code: string) => string | undefined): Row[] {
  const rows: Row[] = [];
  const groups = [...new Set(items.map((i) => i.group))].sort((a, b) => groupOrder(nature, a) - groupOrder(nature, b) || a.localeCompare(b));
  for (const g of groups) {
    const list = items.filter((i) => i.group === g);
    rows.push({ cells: [g, list.reduce((s, i) => s + i.amount, 0)], bold: true });
    for (const i of list) rows.push({ cells: [i.name, i.amount], indent: true, href: i.code ? link(i.code) : undefined });
  }
  return rows;
}

export async function buildReport(kind: ReportKind, sp: Record<string, string | undefined>): Promise<Table> {
  const p = await periodFrom(sp);
  const from = dayStart(p.from), to = dayEnd(p.to);
  const [accounts, entries, codes] = await Promise.all([loadAccounts(), loadEntries(to), sysCodes()]);
  const byCode = new Map(accounts.map((a) => [a.code, a]));
  const ledgerHref = (code: string) => `/admin/books/reports/ledger?account=${code}&from=${p.from}&to=${p.to}`;
  const period = `${fmt(p.from)} to ${fmt(p.to)}`;

  switch (kind) {
    case "profit-loss": {
      const bal = balances(accounts, entries, from, to);
      const pl = profitAndLoss(accounts, bal, await stockFor(from, to));
      const rows: Row[] = [
        { cells: ["Sales", pl.totalSales], bold: true },
        ...pl.sales.map((r) => ({ cells: [r.name, r.amount] as Cell[], indent: true, href: ledgerHref(r.code) })),
        { cells: ["Cost of goods sold", pl.cogs], bold: true },
        { cells: ["Opening stock", pl.stock.opening], indent: true },
        ...pl.direct.map((r) => ({ cells: [r.name, r.amount] as Cell[], indent: true, href: ledgerHref(r.code) })),
        { cells: ["Less: closing stock", -pl.stock.closing], indent: true },
        { cells: ["Gross profit", pl.grossProfit], bold: true },
        { cells: ["Other income", pl.totalOther], bold: true },
        ...pl.other.map((r) => ({ cells: [r.name, r.amount] as Cell[], indent: true, href: ledgerHref(r.code) })),
        { cells: ["Expenses", pl.totalIndirect], bold: true },
        ...pl.indirect.map((r) => ({ cells: [r.name, r.amount] as Cell[], indent: true, href: ledgerHref(r.code) })),
        { cells: [pl.netProfit >= 0 ? "Net profit" : "Net loss", pl.netProfit], bold: true },
      ];
      return {
        title: "Profit & loss", subtitle: period, head: ["", "Amount (₹)"], money: [1], rows,
        note: pl.stock.opening === pl.stock.closing ? "Closing stock is the same as opening stock because no stock value is recorded for this period. Add one in Accounts → Settings (it can be taken from the batch costs)." : undefined,
      };
    }
    case "balance-sheet": {
      const bal = balances(accounts, entries, dayStart(p.startDay), to);
      const st = await stockFor(dayStart(p.startDay), to);
      const bs = balanceSheet(accounts, bal, { opening: st.booksOpening, closing: st.closing });
      const rows: Row[] = [
        { cells: ["Assets", bs.totalAssets], bold: true },
        ...grouped(bs.assets, "ASSET", ledgerHref),
        { cells: ["Liabilities", bs.liabilities.reduce((s, r) => s + r.amount, 0)], bold: true },
        ...grouped(bs.liabilities, "LIABILITY", ledgerHref),
        { cells: ["Capital & reserves", bs.equity.reduce((s, r) => s + r.amount, 0)], bold: true },
        ...grouped(bs.equity, "EQUITY", ledgerHref),
        { cells: ["Liabilities + capital", bs.totalLiabilities], bold: true },
      ];
      return { title: "Balance sheet", subtitle: `As on ${fmt(p.to)}`, head: ["", "Amount (₹)"], money: [1], rows, note: bs.difference ? `Out of balance by ₹${(bs.difference / 100).toFixed(2)}. Check the opening balances.` : undefined };
    }
    case "trial-balance": {
      const bal = balances(accounts, entries, from, to);
      const rows: Row[] = [];
      let tO = 0, tD = 0, tC = 0, tCl = 0;
      for (const n of Object.keys(NATURE_LABEL) as Nature[]) {
        const list = accounts.filter((a) => a.nature === n).map((a) => ({ a, b: bal.get(a.code)! })).filter(({ b }) => b && (b.opening || b.debit || b.credit));
        if (!list.length) continue;
        rows.push({ cells: [NATURE_LABEL[n], null, null, null, null, null], bold: true });
        for (const { a, b } of list) {
          rows.push({ cells: [`${a.code} ${a.name}`, a.group, b.opening, b.debit, b.credit, b.closing], indent: true, href: ledgerHref(a.code) });
          tO += b.opening; tD += b.debit; tC += b.credit; tCl += b.closing;
        }
      }
      rows.push({ cells: ["Total", "", tO, tD, tC, tCl], bold: true });
      return { title: "Trial balance", subtitle: `${period} · balances are + debit / − credit`, head: ["Account", "Group", "Opening", "Debit", "Credit", "Closing"], money: [2, 3, 4, 5], rows, note: tCl ? "The closing column doesn't add up to zero: check the opening balances." : undefined };
    }
    case "ledger": {
      const code = sp.account && byCode.has(sp.account) ? sp.account : codes.bank;
      const acct = byCode.get(code)!;
      const party = sp.party || undefined;
      const all = balances(accounts, entries, from, to).get(code)!;
      const opening = party ? partyOpening(code, party, entries, from) : all.opening;
      const l = ledger(code, entries, opening, from, to, party ?? null);
      const rows: Row[] = [
        { cells: [p.from, "", "Opening balance", "", null, null, l.opening], bold: true },
        ...l.rows.map((r) => ({ cells: [istDay(r.date), r.number, r.narration + (r.party && !party ? ` (${r.party})` : ""), ENTRY_TYPE_LABEL[r.type] ?? r.type, r.debit || null, r.credit || null, r.balance] as Cell[], href: r.href })),
        { cells: [p.to, "", "Closing balance", "", l.debit, l.credit, l.closing], bold: true },
      ];
      return { title: `${acct.code} ${acct.name}${party ? ` · ${party}` : ""}`, subtitle: `${period} · balance + debit / − credit`, head: ["Date", "No.", "Details", "Type", "Debit", "Credit", "Balance"], money: [4, 5, 6], rows };
    }
    case "day-book": {
      const rows: Row[] = [];
      for (const e of entries) {
        if (e.date < from || e.date > to) continue;
        e.lines.forEach((l, i) => rows.push({
          cells: [i ? "" : istDay(e.date), i ? "" : e.number, i ? "" : ENTRY_TYPE_LABEL[e.type] ?? e.type, `${byCode.get(l.account)?.name ?? l.account}${l.party ? ` · ${l.party}` : ""}`, l.debit || null, l.credit || null, i ? "" : e.narration],
          href: i ? undefined : e.href, muted: i > 0,
        }));
      }
      return { title: "Day book", subtitle: period, head: ["Date", "No.", "Type", "Account", "Debit", "Credit", "Details"], money: [4, 5], rows: rows.slice(0, 5000), note: rows.length > 5000 ? "Showing the first 5,000 lines; choose a shorter period." : undefined };
    }
    case "gst": {
      const rows: Row[] = [];
      // Month by month within the period.
      let m = p.from.slice(0, 7);
      while (m <= p.to.slice(0, 7)) {
        const [y, mo] = m.split("-").map(Number);
        const mFrom = `${m}-01` < p.from ? p.from : `${m}-01`;
        const last = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
        const mTo = last > p.to ? p.to : last;
        const g = gstSummary(balances(accounts, entries, dayStart(mFrom), dayEnd(mTo)), codes);
        rows.push({ cells: [new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }), g.rows[0].output, g.rows[1].output, g.rows[2].output, g.input, g.net], href: `/admin/reports?from=${mFrom}&to=${mTo}` });
        m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
      }
      const t = gstSummary(balances(accounts, entries, from, to), codes);
      rows.push({ cells: ["Total", t.rows[0].output, t.rows[1].output, t.rows[2].output, t.input, t.net], bold: true });
      return {
        title: "GST payable", subtitle: `${period} · from the books (sales, credit notes, purchases, expenses, gateway fees)`, head: ["Month", "Output CGST", "Output SGST", "Output IGST", "Input credit", "Net payable"], money: [1, 2, 3, 4, 5], rows,
        note: "Payments of GST to the government are Payment vouchers (debit the Output GST accounts) and don't change this table. File returns from Reports → GST (GSTR-1) and check input credit against GSTR-2B.",
      };
    }
    case "parties": {
      const recv = [codes.businessCustomers, codes.customers], pay = [codes.suppliers];
      const rows: Row[] = [];
      const section = (title: string, list: string[], sign: 1 | -1) => {
        const items = list.flatMap((c) => partyBalances(c, entries, to).map((r) => ({ ...r, code: c }))).filter((r) => sign * r.balance > 0);
        rows.push({ cells: [title, items.reduce((s, r) => s + sign * r.balance, 0)], bold: true });
        for (const r of items) rows.push({ cells: [`${r.party}${r.party === "(no name)" ? ` — ${byCode.get(r.code)?.name}` : ""}`, sign * r.balance], indent: true, href: `/admin/books/reports/ledger?account=${r.code}${r.party === "(no name)" ? "" : `&party=${encodeURIComponent(r.party)}`}&to=${p.to}` });
      };
      section("They owe us (receivables)", recv, 1);
      section("We owe them (payables)", pay, -1);
      return { title: "Who owes / whom we owe", subtitle: `As on ${fmt(p.to)}`, head: ["Party", "Amount (₹)"], money: [1], rows, note: "Store customers are shown as one line (unpaid COD and online payments not yet captured)." };
    }
  }
}

/** The table as an Excel sheet (money in rupees). */
export function tableSheet(t: Table): Sheet {
  const toCell = (v: Cell, i: number) => (typeof v === "number" && t.money.includes(i) ? Math.round(v) / 100 : v);
  const rows = [t.head.map((h, i) => h || (i === 0 ? t.title : "")), ...t.rows.map((r) => r.cells.map((v, i) => (i === 0 && r.indent && typeof v === "string" ? `    ${v}` : toCell(v, i))))];
  const boldRows = t.rows.map((r, i) => (r.bold ? i + 1 : -1)).filter((i) => i > 0);
  const widths = t.head.map((_, i) => (i === 0 ? 40 : t.money.includes(i) ? 16 : 24));
  return { name: t.title.slice(0, 31), rows: [[t.title], [t.subtitle], [], ...rows].map((r) => r) as Sheet["rows"], widths, boldRows: [0, 3, ...boldRows.map((i) => i + 3)] };
}

export type { BookAccount };
