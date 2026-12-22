import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import {
  PAYMENT_METHODS, PO_STATUS_LABEL, PO_STATUS_PILL, billedPaise, canHandleSupplierMoney, fmtDay, isIntraStateSupplier,
  startOfTodayIst, supplierBalances, supplierStatement, todayIst,
} from "@/lib/inventory/purchasing";
import { deleteSupplierPayment, recordSupplierPayment, setSupplierActive } from "../../../purchasingActions";
import { pageGuard } from "../../guard";
import { DeleteButton } from "../../DeleteButton";
import { deleteSupplier } from "../../../deleteActions";
import { ActionForm, ConfirmSubmit } from "../ActionForm";

export const metadata = { title: "Supplier" };

const r2 = (p: number) => rupees(p, { decimals: true });

export default async function SupplierDetail({ params }: { params: Promise<{ id: string }> }) {
  const me = await pageGuard("inventory");
  const finance = canHandleSupplierMoney(me.role);
  const { id } = await params;
  const s = await db.supplier.findUnique({
    where: { id },
    include: {
      purchaseOrders: { orderBy: { createdAt: "desc" }, include: { items: { select: { qty: true, receivedQty: true, unitCostPaise: true, gstRatePct: true } } } },
      payments: { orderBy: { paidAt: "desc" }, include: { po: { select: { id: true, number: true } } } },
    },
  });
  if (!s) notFound();
  const [balances, statement] = await Promise.all([supplierBalances([id]), supplierStatement(id)]);
  const bal = balances.get(id) ?? { billed: 0, paid: 0, owed: 0, overdue: 0, openPOs: 0, openValue: 0 };
  const today = startOfTodayIst();
  const payablePOs = s.purchaseOrders.filter((p) => !["DRAFT", "CANCELLED"].includes(p.status) && p.totalPaise - p.paidPaise > 0);

  return (
    <div className="grid max-w-6xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/admin/suppliers" className="text-sm text-ink-soft hover:underline">← Suppliers</Link>
          <h1 className="page-title">
            {s.name} {!s.isActive && <span className="pill ml-1 align-middle bg-line text-ink-soft">Deactivated</span>}
          </h1>
          <p className="text-sm text-ink-soft">
            {s.paymentDays ? `${s.paymentDays} days credit` : "Pay on delivery"} · {isIntraStateSupplier(s.state) ? "CGST + SGST (same state)" : s.state ? "IGST (other state)" : "State not set"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {s.isActive && <Link href={`/admin/purchase-orders/new?supplier=${s.id}`} className="btn-primary">New purchase order</Link>}
          <Link href={`/admin/suppliers/${s.id}/edit`} className="btn-ghost">Edit</Link>
          <form action={setSupplierActive}>
            <input type="hidden" name="id" value={s.id} />
            <input type="hidden" name="active" value={s.isActive ? "0" : "1"} />
            {s.isActive
              ? <ConfirmSubmit label="Deactivate" confirmText={`Deactivate ${s.name}? You won't be able to raise new purchase orders to them. Existing orders and payments are kept.`} />
              : <button className="btn-ghost">Reactivate</button>}
          </form>
          <DeleteButton action={deleteSupplier} id={s.id} confirm={`Delete the supplier ${s.name}? This can't be undone.`} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <section className="card grid content-start gap-2 p-5 text-sm" aria-labelledby="contact-h">
          <h2 id="contact-h" className="font-bold">Contact</h2>
          <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5">
            <dt className="text-ink-soft">Contact</dt><dd>{s.contactName ?? "—"}</dd>
            <dt className="text-ink-soft">Mobile</dt><dd className="tnum">{s.phone ? <a href={`tel:+91${s.phone}`} className="text-leaf-700 underline">{s.phone}</a> : "—"}</dd>
            <dt className="text-ink-soft">Email</dt><dd className="break-all">{s.email ? <a href={`mailto:${s.email}`} className="text-leaf-700 underline">{s.email}</a> : "—"}</dd>
            <dt className="text-ink-soft">GSTIN</dt><dd className="font-mono">{s.gstin ?? "—"}</dd>
            <dt className="text-ink-soft">Address</dt><dd>{[s.line1, s.city, s.state, s.pincode].filter(Boolean).join(", ") || "—"}</dd>
            {finance && (<><dt className="text-ink-soft">Bank details</dt><dd className="whitespace-pre-line">{s.bankDetails ?? <span className="text-ink-faint">Not added</span>}</dd></>)}
            {s.notes && (<><dt className="text-ink-soft">Notes</dt><dd className="whitespace-pre-line">{s.notes}</dd></>)}
          </dl>
        </section>

        <section className="card grid content-start gap-4 p-5" aria-labelledby="bal-h">
          <h2 id="bal-h" className="font-bold">Balance</h2>
          <dl className="tnum grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div className="rounded-lg bg-leaf-50 p-3"><dt className="text-xs text-ink-soft">Goods received</dt><dd className="text-lg font-bold">{rupees(bal.billed)}</dd></div>
            <div className="rounded-lg bg-leaf-50 p-3"><dt className="text-xs text-ink-soft">Paid</dt><dd className="text-lg font-bold">{rupees(bal.paid)}</dd></div>
            <div className="rounded-lg bg-leaf-50 p-3"><dt className="text-xs text-ink-soft">{bal.owed < 0 ? "Advance with them" : "We owe"}</dt><dd className="text-lg font-bold">{rupees(Math.abs(bal.owed))}</dd></div>
            <div className={`rounded-lg p-3 ${bal.overdue ? "bg-red-50" : "bg-leaf-50"}`}><dt className="text-xs text-ink-soft">Overdue</dt><dd className={`text-lg font-bold ${bal.overdue ? "text-red-700" : ""}`}>{rupees(bal.overdue)}</dd></div>
          </dl>
          {finance ? (
            <details className="rounded-xl border border-line p-3">
              <summary className="cursor-pointer text-sm font-semibold text-leaf-700">Record payment</summary>
              <ActionForm action={recordSupplierPayment} submitLabel="Record payment" pendingLabel="Recording…" resetOnOk className="mt-3 grid gap-3 sm:grid-cols-2">
                <input type="hidden" name="supplierId" value={s.id} />
                <div><label className="label" htmlFor="pay-amt">Amount ₹</label><input id="pay-amt" name="amount" inputMode="decimal" className="input tnum" required placeholder="12500.00" /></div>
                <div><label className="label" htmlFor="pay-date">Paid on</label><input id="pay-date" name="paidAt" type="date" max={todayIst()} defaultValue={todayIst()} className="input" required /></div>
                <div><label className="label" htmlFor="pay-m">Method</label>
                  <select id="pay-m" name="method" className="input" defaultValue="NEFT">{Object.entries(PAYMENT_METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                <div><label className="label" htmlFor="pay-ref">Reference (UTR / cheque no.)</label><input id="pay-ref" name="reference" className="input font-mono" maxLength={80} required /></div>
                <div className="sm:col-span-2"><label className="label" htmlFor="pay-po">Against purchase order</label>
                  <select id="pay-po" name="poId" className="input" defaultValue="">
                    <option value="">On account (not against a specific PO)</option>
                    {payablePOs.map((p) => <option key={p.id} value={p.id}>{p.number} · {r2(p.totalPaise - p.paidPaise)} left of {r2(p.totalPaise)}</option>)}
                  </select></div>
              </ActionForm>
            </details>
          ) : (
            <p className="text-xs text-ink-faint">Supplier payments are recorded by admins and managers.</p>
          )}
        </section>
      </div>

      <section className="card overflow-hidden" aria-labelledby="pos-h">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
          <h2 id="pos-h" className="font-bold">Purchase orders <span className="tnum font-normal text-ink-soft">({s.purchaseOrders.length})</span></h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="text-left text-xs uppercase"><tr><th scope="col" className="px-5 py-2">PO</th><th scope="col">Status</th><th scope="col">Expected</th><th scope="col" className="text-right">Total</th><th scope="col" className="text-right">Received</th><th scope="col" className="text-right">Paid</th><th scope="col" className="px-5">Due</th></tr></thead>
            <tbody className="divide-y divide-line">
              {s.purchaseOrders.map((p) => {
                const billed = billedPaise(p);
                const overdue = p.dueDate && p.dueDate < today && billed - p.paidPaise > 0;
                return (
                  <tr key={p.id} className="hover:bg-leaf-50">
                    <td className="px-5 py-2"><Link href={`/admin/purchase-orders/${p.id}`} className="font-semibold text-leaf-700 hover:underline">{p.number}</Link><span className="block text-xs text-ink-faint">{fmtDay(p.createdAt)}</span></td>
                    <td><span className={`pill ${PO_STATUS_PILL[p.status]}`}>{PO_STATUS_LABEL[p.status]}</span></td>
                    <td>{fmtDay(p.expectedAt)}</td>
                    <td className="tnum text-right">{r2(p.totalPaise)}</td>
                    <td className="tnum text-right">{billed ? r2(billed) : "–"}</td>
                    <td className="tnum text-right">{p.paidPaise ? r2(p.paidPaise) : "–"}</td>
                    <td className={`px-5 ${overdue ? "font-semibold text-red-700" : ""}`}>{p.dueDate ? fmtDay(p.dueDate) : "–"}{overdue ? " · overdue" : ""}</td>
                  </tr>
                );
              })}
              {s.purchaseOrders.length === 0 && <tr><td colSpan={7} className="px-5 py-6 text-center text-ink-soft">No purchase orders yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card overflow-hidden" aria-labelledby="pay-h">
        <h2 id="pay-h" className="border-b border-line px-5 py-3 font-bold">Payments <span className="tnum font-normal text-ink-soft">({s.payments.length})</span></h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-xs uppercase"><tr><th scope="col" className="px-5 py-2">Date</th><th scope="col">Method</th><th scope="col">Reference</th><th scope="col">Against</th><th scope="col" className="text-right">Amount</th><th scope="col" className="px-5"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody className="divide-y divide-line">
              {s.payments.map((p) => (
                <tr key={p.id}>
                  <td className="px-5 py-2">{fmtDay(p.paidAt)}</td>
                  <td>{PAYMENT_METHODS[p.method] ?? p.method}</td>
                  <td className="font-mono text-xs">{p.reference}</td>
                  <td>{p.po ? <Link href={`/admin/purchase-orders/${p.po.id}`} className="text-leaf-700 underline">{p.po.number}</Link> : "On account"}</td>
                  <td className="tnum text-right font-semibold">{r2(p.amountPaise)}</td>
                  <td className="px-5 text-right">
                    {finance && (
                      <form action={deleteSupplierPayment}>
                        <input type="hidden" name="id" value={p.id} />
                        <ConfirmSubmit label="Remove" className="text-xs font-semibold text-red-700 underline" confirmText={`Remove the ${r2(p.amountPaise)} payment (ref ${p.reference})? Use this only to correct a mistake.`} />
                      </form>
                    )}
                  </td>
                </tr>
              ))}
              {s.payments.length === 0 && <tr><td colSpan={6} className="px-5 py-6 text-center text-ink-soft">No payments recorded.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card overflow-hidden" aria-labelledby="st-h">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
          <div>
            <h2 id="st-h" className="font-bold">Statement</h2>
            <p className="text-xs text-ink-soft">Bills are the value of goods received on each PO (incl. GST and freight). Balance is what we owe.</p>
          </div>
          <a href={`/api/admin/suppliers/statement?id=${s.id}`} className="btn-ghost" download>Download CSV</a>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="text-left text-xs uppercase"><tr><th scope="col" className="px-5 py-2">Date</th><th scope="col">Reference</th><th scope="col">Details</th><th scope="col" className="text-right">Bill</th><th scope="col" className="text-right">Paid</th><th scope="col" className="px-5 text-right">Balance</th></tr></thead>
            <tbody className="tnum divide-y divide-line">
              {statement.map((r, i) => (
                <tr key={i}>
                  <td className="px-5 py-2">{fmtDay(r.date)}</td>
                  <td>{r.kind === "BILL" && r.poId ? <Link href={`/admin/purchase-orders/${r.poId}`} className="font-semibold text-leaf-700 underline">{r.ref}</Link> : <span className="font-mono text-xs">{r.ref}</span>}</td>
                  <td>{r.detail}</td>
                  <td className="text-right">{r.debit ? r2(r.debit) : ""}</td>
                  <td className="text-right">{r.credit ? r2(r.credit) : ""}</td>
                  <td className="px-5 text-right font-semibold">{r2(r.balance)}</td>
                </tr>
              ))}
              {statement.length === 0 && <tr><td colSpan={6} className="px-5 py-6 text-center text-ink-soft">Nothing received or paid yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
