import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import {
  PAYMENT_METHODS, PO_STATUS_LABEL, PO_STATUS_PILL, billedPaise, canHandleSupplierMoney, fmtDay, isIntraStateSupplier, istInput,
  lineAmounts, splitGst, startOfTodayIst, todayIst,
} from "@/lib/inventory/purchasing";
import { changePOStatus, deleteDraftPO, recordSupplierPayment, savePOInvoice, sendPOWhatsApp } from "../../../purchasingActions";
import { pageGuard } from "../../guard";
import { ActionForm, ConfirmSubmit } from "../../suppliers/ActionForm";
import { ReceiveForm } from "./ReceiveForm";
import { listWarehouses } from "@/lib/inventory/warehouses";

export const metadata = { title: "Purchase order" };

const r2 = (p: number) => rupees(p, { decimals: true });

export default async function PODetail({ params }: { params: Promise<{ id: string }> }) {
  const me = await pageGuard("inventory");
  const finance = canHandleSupplierMoney(me.role);
  const { id } = await params;
  const po = await db.purchaseOrder.findUnique({
    where: { id },
    include: {
      supplier: true,
      items: {
        orderBy: { id: "asc" },
        include: {
          variant: { select: { sku: true, product: { select: { shelfLifeDays: true } } } },
          batches: { orderBy: { createdAt: "asc" }, select: { id: true, batchNo: true, qtyReceived: true, qtyOnHand: true, expiryDate: true, createdAt: true } },
        },
      },
      payments: { orderBy: { paidAt: "desc" } },
    },
  });
  if (!po) notFound();
  const intra = isIntraStateSupplier(po.supplier.state);
  const gst = splitGst(po.taxPaise, intra);
  const billed = billedPaise(po);
  const balance = billed - po.paidPaise;
  const today = startOfTodayIst();
  const payOverdue = balance > 0 && po.dueDate && po.dueDate < today;
  const receiving = ["SENT", "PARTLY_RECEIVED"].includes(po.status);
  const lateDelivery = receiving && po.expectedAt && po.expectedAt < today;
  const batches = po.items.flatMap((i) => i.batches.map((b) => ({ ...b, sku: i.variant?.sku ?? "", description: i.description })));

  return (
    <div className="grid max-w-6xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/admin/purchase-orders" className="text-sm text-ink-soft hover:underline">← Purchase orders</Link>
          <h1 className="flex flex-wrap items-center gap-2 page-title">
            {po.number} <span className={`pill ${PO_STATUS_PILL[po.status]}`}>{PO_STATUS_LABEL[po.status]}</span>
          </h1>
          <p className="text-sm text-ink-soft">
            <Link href={`/admin/suppliers/${po.supplier.id}`} className="font-semibold text-leaf-700 underline">{po.supplier.name}</Link>
            {" · "}raised {fmtDay(po.createdAt)} by {po.createdBy}
            {po.sentAt ? ` · sent ${fmtDay(po.sentAt)}` : ""}
            {" · "}<span className={lateDelivery ? "font-semibold text-red-700" : ""}>expected {fmtDay(po.expectedAt)}{lateDelivery ? " (late)" : ""}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          <Link href={`/admin/print/purchase-order?id=${po.id}`} target="_blank" className="btn-ghost">Print / PDF</Link>
          {po.status === "DRAFT" && <Link href={`/admin/purchase-orders/${po.id}/edit`} className="btn-ghost">Edit</Link>}
        </div>
      </div>

      {(po.status === "DRAFT" || receiving || po.status === "RECEIVED") && (
        <section className="card flex flex-wrap items-start gap-3 p-4" aria-label="Purchase order actions">
          {po.status === "DRAFT" && (
            <ActionForm action={changePOStatus} submitLabel="Mark as sent" className="flex flex-wrap items-center gap-2" confirmText="Mark this PO as sent? It can't be edited after that.">
              <input type="hidden" name="id" value={po.id} /><input type="hidden" name="op" value="send" />
            </ActionForm>
          )}
          {po.status !== "RECEIVED" && (
            <ActionForm action={sendPOWhatsApp} submitLabel={po.status === "DRAFT" ? "Send by WhatsApp" : "Re-send by WhatsApp"} pendingLabel="Sending…" buttonClass="btn-ghost" className="flex flex-wrap items-center gap-2"
              confirmText={po.supplier.phone ? `Send a summary of ${po.number} to ${po.supplier.phone} on WhatsApp?${po.status === "DRAFT" ? " The PO will be marked as sent." : ""}` : undefined}>
              <input type="hidden" name="id" value={po.id} />
            </ActionForm>
          )}
          {(po.status === "RECEIVED" || po.status === "PARTLY_RECEIVED") && (
            <ActionForm action={changePOStatus} submitLabel={po.status === "RECEIVED" ? "Close PO" : "Close (short delivery)"} buttonClass="btn-ghost" className="flex flex-wrap items-center gap-2"
              confirmText={po.status === "RECEIVED" ? "Close this purchase order? Payments can still be recorded." : "Close this PO without the remaining quantity? Nothing more will be expected from the supplier."}>
              <input type="hidden" name="id" value={po.id} /><input type="hidden" name="op" value="close" />
            </ActionForm>
          )}
          {(po.status === "DRAFT" || po.status === "SENT") && (
            <ActionForm action={changePOStatus} submitLabel="Cancel PO" buttonClass="btn-ghost text-red-700" className="flex flex-wrap items-center gap-2" confirmText={`Cancel ${po.number}? Tell the supplier too.`}>
              <input type="hidden" name="id" value={po.id} /><input type="hidden" name="op" value="cancel" />
            </ActionForm>
          )}
          {po.status === "DRAFT" && (
            <form action={deleteDraftPO}>
              <input type="hidden" name="id" value={po.id} />
              <ConfirmSubmit label="Delete draft" className="btn-ghost text-red-700" confirmText={`Delete draft ${po.number}? This can't be undone.`} />
            </form>
          )}
        </section>
      )}

      <section className="card overflow-hidden" aria-labelledby="lines-h">
        <h2 id="lines-h" className="border-b border-line px-5 py-3 font-bold">Lines</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="text-left text-xs uppercase">
              <tr>
                <th scope="col" className="px-5 py-2">Item</th><th scope="col">HSN</th><th scope="col" className="text-right">Ordered</th><th scope="col" className="text-right">Received</th>
                <th scope="col" className="text-right">Rate (ex-GST)</th><th scope="col" className="text-right">GST</th><th scope="col" className="px-5 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="tnum divide-y divide-line">
              {po.items.map((i) => {
                const a = lineAmounts(i.qty, i.unitCostPaise, i.gstRatePct);
                const done = i.receivedQty >= i.qty;
                return (
                  <tr key={i.id}>
                    <td className="px-5 py-2">{i.description}<span className="block text-xs text-ink-faint">{i.variant ? <span className="font-mono">{i.variant.sku}</span> : "Material"}</span></td>
                    <td>{i.hsnCode ?? "—"}</td>
                    <td className="text-right">{i.qty.toLocaleString("en-IN")} {i.unit}</td>
                    <td className={`text-right ${done ? "text-leaf-700" : i.receivedQty ? "text-grain-700" : ""}`}>{i.receivedQty.toLocaleString("en-IN")}{done ? " ✓" : ""}</td>
                    <td className="text-right">{r2(i.unitCostPaise)}</td>
                    <td className="text-right">{i.gstRatePct}% · {r2(a.tax)}</td>
                    <td className="px-5 text-right font-semibold">{r2(a.total)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="tnum text-sm">
              <tr className="border-t border-line"><td colSpan={6} className="px-5 py-1 text-right">Taxable value</td><td className="px-5 text-right">{r2(po.subtotalPaise)}</td></tr>
              {intra ? (
                <>
                  <tr><td colSpan={6} className="px-5 py-1 text-right">CGST</td><td className="px-5 text-right">{r2(gst.cgst)}</td></tr>
                  <tr><td colSpan={6} className="px-5 py-1 text-right">SGST</td><td className="px-5 text-right">{r2(gst.sgst)}</td></tr>
                </>
              ) : (
                <tr><td colSpan={6} className="px-5 py-1 text-right">IGST</td><td className="px-5 text-right">{r2(gst.igst)}</td></tr>
              )}
              {po.freightPaise > 0 && <tr><td colSpan={6} className="px-5 py-1 text-right">Freight</td><td className="px-5 text-right">{r2(po.freightPaise)}</td></tr>}
              <tr className="font-bold"><td colSpan={6} className="px-5 py-2 text-right text-base">Total</td><td className="px-5 text-right text-base">{r2(po.totalPaise)}</td></tr>
            </tfoot>
          </table>
        </div>
        {po.notes && <p className="whitespace-pre-line border-t border-line px-5 py-3 text-sm"><b>Notes:</b> {po.notes}</p>}
      </section>

      {receiving && (
        <section className="card overflow-hidden" aria-labelledby="recv-h">
          <h2 id="recv-h" className="border-b border-line bg-leaf-50/60 px-5 py-3 font-bold">Receive delivery</h2>
          <ReceiveForm
            version={po.items.map((i) => i.receivedQty).join("-")}
            poId={po.id}
            today={todayIst()}
            warehouses={(await listWarehouses({ activeOnly: true })).map((w) => ({ id: w.id, code: w.code, name: w.name }))}
            lines={po.items.map((i) => ({
              id: i.id, description: i.description, sku: i.variant?.sku ?? null, unit: i.unit, qty: i.qty, receivedQty: i.receivedQty,
              isPack: !!i.variantId, shelfLifeDays: i.variant?.product.shelfLifeDays ?? 180,
            }))}
          />
        </section>
      )}

      {batches.length > 0 && (
        <section className="card overflow-hidden" aria-labelledby="batch-h">
          <h2 id="batch-h" className="border-b border-line px-5 py-3 font-bold">Batches received</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-sm">
              <thead className="text-left text-xs uppercase"><tr><th scope="col" className="px-5 py-2">Batch</th><th scope="col">Pack</th><th scope="col">Received on</th><th scope="col">Expiry</th><th scope="col" className="text-right">Received</th><th scope="col" className="px-5 text-right">On hand</th></tr></thead>
              <tbody className="tnum divide-y divide-line">
                {batches.map((b) => (
                  <tr key={b.id}>
                    <td className="px-5 py-2"><Link href={`/admin/inventory/${b.id}`} className="font-mono font-semibold text-leaf-700 underline">{b.batchNo}</Link></td>
                    <td>{b.description}<span className="block font-mono text-xs text-ink-faint">{b.sku}</span></td>
                    <td>{fmtDay(b.createdAt)}</td>
                    <td>{b.expiryDate.toLocaleDateString("en-IN")}</td>
                    <td className="text-right">{b.qtyReceived}</td>
                    <td className="px-5 text-right">{b.qtyOnHand}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {po.status !== "DRAFT" && po.status !== "CANCELLED" && (
        <section className="card grid gap-5 p-5 lg:grid-cols-2" aria-labelledby="bill-h">
          <div className="grid content-start gap-3">
            <h2 id="bill-h" className="font-bold">Supplier invoice &amp; payment</h2>
            <dl className="tnum grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm">
              <dt>Goods received (incl. GST{po.freightPaise ? " + freight" : ""})</dt><dd className="text-right">{r2(billed)}</dd>
              <dt>Paid against this PO</dt><dd className="text-right">{r2(po.paidPaise)}</dd>
              <dt className="font-bold">{balance < 0 ? "Advance paid" : "Balance to pay"}</dt><dd className="text-right font-bold">{r2(Math.abs(balance))}</dd>
              <dt>Payment due</dt><dd className={`text-right ${payOverdue ? "font-semibold text-red-700" : ""}`}>{po.dueDate ? fmtDay(po.dueDate) : "—"}{payOverdue ? " · overdue" : ""}</dd>
            </dl>
            <ActionForm action={savePOInvoice} submitLabel={po.invoiceNo ? "Update invoice" : "Save invoice"} buttonClass="btn-ghost" className="grid gap-3 rounded-xl border border-line p-3 sm:grid-cols-2">
              <input type="hidden" name="id" value={po.id} />
              <div><label className="label" htmlFor="inv-no">Supplier invoice no.</label><input id="inv-no" name="invoiceNo" defaultValue={po.invoiceNo ?? ""} maxLength={40} className="input font-mono" required /></div>
              <div><label className="label" htmlFor="inv-d">Invoice date</label><input id="inv-d" name="invoiceDate" type="date" max={todayIst()} defaultValue={istInput(po.invoiceDate)} className="input" required /></div>
              <p className="text-xs text-ink-faint sm:col-span-2">Due date = invoice date + {po.supplier.paymentDays} days ({po.supplier.paymentDays ? "supplier's credit terms" : "pay on delivery"}).</p>
            </ActionForm>
          </div>
          <div className="grid content-start gap-3">
            <h3 className="font-bold">Payments</h3>
            {po.payments.length === 0 ? <p className="text-sm text-ink-soft">No payments against this PO yet.</p> : (
              <ul className="grid gap-1 text-sm">
                {po.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap justify-between gap-2 border-b border-line py-1">
                    <span>{fmtDay(p.paidAt)} · {PAYMENT_METHODS[p.method] ?? p.method} · <span className="font-mono text-xs">{p.reference}</span></span>
                    <span className="tnum font-semibold">{r2(p.amountPaise)}</span>
                  </li>
                ))}
              </ul>
            )}
            {finance ? (
              po.totalPaise - po.paidPaise > 0 && (
                <ActionForm action={recordSupplierPayment} submitLabel="Record payment" pendingLabel="Recording…" resetOnOk className="grid gap-3 rounded-xl border border-line p-3 sm:grid-cols-2">
                  <input type="hidden" name="supplierId" value={po.supplierId} />
                  <input type="hidden" name="poId" value={po.id} />
                  <div><label className="label" htmlFor="pp-amt">Amount ₹</label><input id="pp-amt" name="amount" inputMode="decimal" className="input tnum" defaultValue={balance > 0 ? (balance / 100).toFixed(2) : ""} required /></div>
                  <div><label className="label" htmlFor="pp-d">Paid on</label><input id="pp-d" name="paidAt" type="date" max={todayIst()} defaultValue={todayIst()} className="input" required /></div>
                  <div><label className="label" htmlFor="pp-m">Method</label><select id="pp-m" name="method" className="input" defaultValue="NEFT">{Object.entries(PAYMENT_METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                  <div><label className="label" htmlFor="pp-r">Reference (UTR / cheque no.)</label><input id="pp-r" name="reference" maxLength={80} className="input font-mono" required /></div>
                </ActionForm>
              )
            ) : (
              <p className="text-xs text-ink-faint">Supplier payments are recorded by admins and managers.</p>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
