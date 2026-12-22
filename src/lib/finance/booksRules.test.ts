import { test } from "node:test";
import assert from "node:assert/strict";
import { balanceSheet, balances, entry, expenseLines, gstSummary, ledger, matchStatement, openingDifference, parseStatement, partyBalances, profitAndLoss, statementDate, voucherProblem, type AccountRow, type Entry } from "@/lib/finance/booksRules";

const A = (code: string, nature: AccountRow["nature"], group: string, openingPaise = 0, systemKey?: string): AccountRow => ({ code, name: code, nature, group, openingPaise, systemKey });
const accounts: AccountRow[] = [
  A("bank", "ASSET", "Bank & cash", 100000), A("cust", "ASSET", "Receivables"), A("stock", "ASSET", "Stock", 50000, "stock"),
  A("sup", "LIABILITY", "Payables"), A("gst", "LIABILITY", "Duties & taxes"), A("cap", "EQUITY", "Capital & reserves", -150000),
  A("sales", "INCOME", "Sales"), A("purch", "EXPENSE", "Direct expenses"), A("rent", "EXPENSE", "Indirect expenses"),
];
const d = (s: string) => new Date(`${s}T12:00:00+05:30`);
const base = (n: string, day: string) => ({ key: n, date: d(day), type: "JOURNAL", number: n, narration: n });
const entries: Entry[] = [
  entry(base("s1", "2026-04-05"), [["cust", 10500], ["sales", -10000], ["gst", -500]]),
  entry(base("r1", "2026-04-06"), [["bank", 10500], ["cust", -10500]]),
  entry(base("p1", "2026-04-10"), [["purch", 20000], ["sup", -20000, "Millet Farms"]]),
  entry(base("x1", "2026-05-01"), [["rent", 5000], ["bank", -5000]]),
];

test("entries must balance and vouchers are checked", () => {
  assert.throws(() => entry(base("bad", "2026-04-01"), [["bank", 100], ["cust", -90]]));
  assert.equal(voucherProblem([{ account: "a", debit: 100, credit: 0 }, { account: "b", debit: 0, credit: 100 }]), null);
  assert.match(voucherProblem([{ account: "a", debit: 100, credit: 0 }, { account: "b", debit: 0, credit: 90 }])!, /must be equal/);
  assert.match(voucherProblem([{ account: "a", debit: 100, credit: 0 }])!, /two lines/);
  assert.match(voucherProblem([{ account: "a", debit: 100, credit: 100 }, { account: "b", debit: 0, credit: 0 }])!, /two lines|not both/);
});

test("expense with GST: claimable and not", () => {
  const codes = { cgst: "ic", sgst: "is", igst: "ii" };
  const a = expenseLines({ expense: "rent", taxable: 10000, gstRatePct: 18, intra: true, itcEligible: true, paidFrom: "bank", codes });
  assert.equal(a.total, 11800);
  assert.deepEqual(a.lines.map((l) => [l.account, l.debit, l.credit]), [["rent", 10000, 0], ["ic", 900, 0], ["is", 900, 0], ["bank", 0, 11800]]);
  const b = expenseLines({ expense: "rent", taxable: 10000, gstRatePct: 18, intra: false, itcEligible: false, paidFrom: "sup", party: "X", codes });
  assert.deepEqual(b.lines.map((l) => [l.account, l.debit, l.credit]), [["rent", 11800, 0], ["sup", 0, 11800]]);
});

test("profit and loss with stock, and a balance sheet that balances", () => {
  const bal = balances(accounts, entries, d("2026-04-01"), d("2026-05-31"));
  const pl = profitAndLoss(accounts, bal, { opening: 50000, closing: 60000 });
  assert.equal(pl.totalSales, 10000);
  assert.equal(pl.cogs, 50000 + 20000 - 60000);
  assert.equal(pl.grossProfit, 0);
  assert.equal(pl.netProfit, -5000);
  const bs = balanceSheet(accounts, bal, { opening: 50000, closing: 60000 });
  assert.equal(bs.difference, 0);
  assert.equal(bs.assets.find((r) => r.code === "stock")?.amount, 60000);
  assert.equal(bs.equity.find((r) => r.name === "Profit & loss to date")?.amount, -5000);
});

test("opening difference, ledger, parties and GST", () => {
  assert.equal(openingDifference(accounts), 0);
  assert.equal(openingDifference([{ openingPaise: 100 }, { openingPaise: -40 }]), -60);
  const l = ledger("bank", entries, 100000, d("2026-04-01"), d("2026-05-31"));
  assert.deepEqual(l.rows.map((r) => r.balance), [110500, 105500]);
  assert.deepEqual(partyBalances("sup", entries, d("2026-12-31")), [{ party: "Millet Farms", balance: -20000 }]);
  const bal = balances(accounts, entries, d("2026-04-01"), d("2026-04-30"));
  const g = gstSummary(bal, { outputCgst: "gst", outputSgst: "none", outputIgst: "none2", inputCgst: "x", inputSgst: "y", inputIgst: "z" });
  assert.equal(g.net, 500);
});

test("bank statement: dates, two-column and one-column files, matching", () => {
  assert.equal(statementDate("15/12/2026"), "2026-12-15");
  assert.equal(statementDate("15-Dec-26"), "2026-12-15");
  assert.equal(statementDate("2026-12-15"), "2026-12-15");
  assert.equal(statementDate("31/02/2026"), null);
  assert.equal(statementDate("46371"), "2026-12-15");
  const a = parseStatement([["Account statement"], ["Date", "Narration", "Chq./Ref.No.", "Withdrawal Amt.", "Deposit Amt.", "Closing Balance"], ["01/12/26", "RAZORPAY SETL", "UTR1", "", "10,500.00", "1"], ["02/12/26", "RENT", "", "5,000.00", "", "1"], ["", "total", "", "", "", ""]]);
  assert.equal(a.problem, null);
  assert.deepEqual(a.rows.map((r) => r.amount), [1050000, -500000]);
  const b = parseStatement([["Txn Date", "Description", "Amount", "Dr/Cr"], ["2026-12-03", "NEFT IN", "2500", "CR"], ["2026-12-04", "UPI OUT", "300", "DR"]]);
  assert.deepEqual(b.rows.map((r) => r.amount), [250000, -30000]);
  const m = matchStatement([{ id: "s1", date: d("2026-12-01"), amountPaise: 1050000 }, { id: "s2", date: d("2026-12-02"), amountPaise: -500000 }],
    [{ key: "e1", date: d("2026-11-29"), amount: 1050000 }, { key: "e2", date: d("2026-12-20"), amount: -500000 }]);
  assert.equal(m.get("s1"), "e1");
  assert.equal(m.has("s2"), false);
});
