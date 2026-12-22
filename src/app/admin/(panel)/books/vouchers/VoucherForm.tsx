"use client";

import { useMemo, useState } from "react";
import { useServerForm } from "@/components/useServerForm";
import { saveVoucher } from "../../../booksActions";
import { VOUCHER_TYPES, type VoucherType } from "@/lib/finance/booksRules";

export type AccountOption = { id: string; code: string; name: string; nature: string; group: string; gstRatePct: number | null; systemKey: string | null };
type Prefill = { type?: VoucherType; date?: string; amount?: string; narration?: string; reference?: string; fromAccount?: string; toAccount?: string; statementLineId?: string; back?: string };

const STATES = ["Tamil Nadu", "Karnataka", "Kerala", "Andhra Pradesh", "Telangana", "Maharashtra", "Delhi", "Gujarat", "Puducherry", "Other state"];

/** New voucher. Expense / payment / receipt / contra are simple forms; journal has free lines. */
export function VoucherForm({ accounts, today, homeState, prefill = {} }: { accounts: AccountOption[]; today: string; homeState: string; prefill?: Prefill }) {
  const [state, onSubmit, pending] = useServerForm(saveVoucher);
  const [type, setType] = useState<VoucherType>(prefill.type ?? "EXPENSE");
  const [expense, setExpense] = useState("");
  const [rate, setRate] = useState("0");
  const [amount, setAmount] = useState(prefill.amount ?? "");
  const [paidFrom, setPaidFrom] = useState("");
  const [gstin, setGstin] = useState("");
  const [lines, setLines] = useState([0, 1, 2, 3]);
  const money = accounts.filter((a) => a.group === "Bank & cash" || a.group === "Money on the way");
  const expenseAccounts = accounts.filter((a) => a.nature === "EXPENSE" || a.group === "Fixed assets" || a.group === "Current assets");
  const opt = (a: AccountOption) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>;
  const grouped = (list: AccountOption[]) => ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"].map((n) => {
    const l = list.filter((a) => a.nature === n);
    return l.length ? <optgroup key={n} label={{ ASSET: "Assets", LIABILITY: "Liabilities", EQUITY: "Capital", INCOME: "Income", EXPENSE: "Expenses" }[n]}>{l.map(opt)}</optgroup> : null;
  });
  const total = useMemo(() => {
    const a = Number(amount || 0);
    return Number.isFinite(a) ? a + Math.round(a * Number(rate)) / 100 : 0;
  }, [amount, rate]);
  const others = accounts.filter((a) => !(a.group === "Bank & cash"));
  return (
    <form onSubmit={onSubmit} className="grid gap-4" aria-busy={pending}>
      <input type="hidden" name="type" value={type} />
      {prefill.statementLineId && <input type="hidden" name="statementLineId" value={prefill.statementLineId} />}
      {prefill.back && <input type="hidden" name="back" value={prefill.back} />}
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Voucher type">
        {(Object.keys(VOUCHER_TYPES) as VoucherType[]).map((t) => (
          <button key={t} type="button" role="radio" aria-checked={type === t} onClick={() => setType(t)}
            className={`pill border px-3 py-1.5 text-[13px] ${type === t ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white"}`}>{VOUCHER_TYPES[t].label}</button>
        ))}
      </div>
      <p className="text-sm text-ink-soft">{VOUCHER_TYPES[type].help}</p>

      <fieldset disabled={pending} className="card grid gap-3 p-5 sm:grid-cols-2">
        <div><label className="label" htmlFor="v-date">Date</label><input id="v-date" type="date" name="date" defaultValue={prefill.date ?? today} max={today} required className="input" /></div>
        <div><label className="label" htmlFor="v-ref">{type === "EXPENSE" ? "Bill number" : "Reference (cheque / UTR)"}</label><input id="v-ref" name="reference" defaultValue={prefill.reference} maxLength={80} className="input" /></div>

        {type === "EXPENSE" && (
          <>
            <div className="sm:col-span-2"><label className="label" htmlFor="v-exp">What was it for?</label>
              <select id="v-exp" name="expenseAccount" required value={expense} onChange={(e) => { setExpense(e.target.value); const a = accounts.find((x) => x.id === e.target.value); if (a?.gstRatePct != null) setRate(String(a.gstRatePct)); }} className="input">
                <option value="">Choose…</option>
                <optgroup label="Expenses">{expenseAccounts.filter((a) => a.nature === "EXPENSE").map(opt)}</optgroup>
                <optgroup label="Things bought to keep (assets)">{expenseAccounts.filter((a) => a.nature !== "EXPENSE").map(opt)}</optgroup>
              </select></div>
            <div><label className="label" htmlFor="v-amt">Amount before GST (₹)</label><input id="v-amt" name="amount" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} className="input tnum" placeholder="0.00" /></div>
            <div><label className="label" htmlFor="v-rate">GST on the bill</label>
              <select id="v-rate" name="gstRate" value={rate} onChange={(e) => setRate(e.target.value)} className="input">{["0", "5", "12", "18", "28"].map((r) => <option key={r} value={r}>{r === "0" ? "No GST" : `${r}%`}</option>)}</select></div>
            <div><label className="label" htmlFor="v-paid">Paid from</label>
              <select id="v-paid" name="paidFrom" required value={paidFrom} onChange={(e) => setPaidFrom(e.target.value)} className="input">
                <option value="">Choose…</option>{money.filter((a) => a.group === "Bank & cash").map(opt)}<option value="OWED">Not paid yet (owed to the supplier)</option>
              </select></div>
            <p className="self-end pb-2 text-sm">Bill total: <b className="tnum">₹{total.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b></p>
            <div><label className="label" htmlFor="v-party">Supplier / payee {paidFrom === "OWED" ? "" : "(optional)"}</label><input id="v-party" name="partyName" maxLength={120} required={paidFrom === "OWED"} className="input" /></div>
            <div><label className="label" htmlFor="v-gstin">Supplier GSTIN (for GST credit)</label><input id="v-gstin" name="partyGstin" value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} maxLength={15} className="input font-mono" placeholder="33ABCDE1234F1Z5" /></div>
            {rate !== "0" && (
              <>
                <div><label className="label" htmlFor="v-state">Supplier&apos;s state</label>
                  <select id="v-state" name="supplierState" defaultValue={homeState} className="input">{STATES.map((s) => <option key={s} value={s === "Other state" ? "Other" : s}>{s}{s === homeState ? " (same state: CGST + SGST)" : ""}</option>)}</select></div>
                <label className="flex items-start gap-2 self-end pb-2 text-sm"><input type="checkbox" name="itc" defaultChecked className="mt-0.5 h-4 w-4 accent-leaf-700" disabled={!gstin} />
                  <span>Claim GST credit (input tax){!gstin && <span className="block text-xs text-ink-soft">Needs the supplier&apos;s GSTIN on the bill; without it the GST is part of the cost.</span>}</span></label>
              </>
            )}
          </>
        )}

        {(type === "PAYMENT" || type === "RECEIPT" || type === "CONTRA") && (
          <>
            <div><label className="label" htmlFor="v-from">{type === "PAYMENT" ? "Paid from" : type === "RECEIPT" ? "Received for / from" : "From"}</label>
              <select id="v-from" name="fromAccount" required defaultValue={prefill.fromAccount ?? ""} className="input"><option value="">Choose…</option>
                {type === "PAYMENT" ? money.map(opt) : type === "RECEIPT" ? grouped(others) : money.map(opt)}</select></div>
            <div><label className="label" htmlFor="v-to">{type === "PAYMENT" ? "Paid for / to" : type === "RECEIPT" ? "Received into" : "To"}</label>
              <select id="v-to" name="toAccount" required defaultValue={prefill.toAccount ?? ""} className="input"><option value="">Choose…</option>
                {type === "PAYMENT" ? grouped(others) : money.map(opt)}</select></div>
            <div><label className="label" htmlFor="v-amt2">Amount (₹)</label><input id="v-amt2" name="amount" inputMode="decimal" required defaultValue={prefill.amount} className="input tnum" placeholder="0.00" /></div>
            {type !== "CONTRA" && <div><label className="label" htmlFor="v-party2">Party (supplier, business, person)</label><input id="v-party2" name="partyName" maxLength={120} className="input" /></div>}
          </>
        )}

        {type === "JOURNAL" && (
          <div className="grid gap-2 sm:col-span-2">
            <div className="hidden grid-cols-[1fr_120px_120px_1fr] gap-2 text-xs text-ink-soft sm:grid"><span>Account</span><span>Debit ₹</span><span>Credit ₹</span><span>Party (optional)</span></div>
            {lines.map((k, i) => (
              <div key={k} className="grid gap-2 sm:grid-cols-[1fr_120px_120px_1fr]">
                <select name="lineAccount" aria-label={`Line ${i + 1} account`} className="input py-1.5"><option value="">Account…</option>{grouped(accounts)}</select>
                <input name="lineDebit" aria-label={`Line ${i + 1} debit`} inputMode="decimal" className="input py-1.5 tnum" placeholder="Debit" />
                <input name="lineCredit" aria-label={`Line ${i + 1} credit`} inputMode="decimal" className="input py-1.5 tnum" placeholder="Credit" />
                <input name="lineParty" aria-label={`Line ${i + 1} party`} className="input py-1.5" placeholder="Party" />
              </div>
            ))}
            <button type="button" className="justify-self-start text-sm text-leaf-700 underline" onClick={() => setLines((l) => [...l, Math.max(...l) + 1])}>+ Add a line</button>
          </div>
        )}

        <div className="sm:col-span-2"><label className="label" htmlFor="v-narr">Narration</label><input id="v-narr" name="narration" defaultValue={prefill.narration} maxLength={300} className="input" placeholder={type === "EXPENSE" ? "E.g. Shop rent for December" : "What this is for"} /></div>
      </fieldset>
      {state?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>}
      <button className="btn-primary justify-self-start" disabled={pending}>{pending ? "Saving…" : `Save ${VOUCHER_TYPES[type].label.toLowerCase()}`}</button>
    </form>
  );
}
