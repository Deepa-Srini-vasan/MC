import { courierBookingAvailable } from "@/lib/shipping/courier";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { pageGuard } from "../../guard";
import { canRefund as roleCanRefund } from "@/lib/orders/refundLimits";
import { ActionForm } from "../../orders/ActionForm";
import { refundable } from "../../orders/helpers";
import {
  FREQUENT_RETURNER, NO_PICKUP_BELOW_PAISE, POINTS_BONUS_PCT, RESOLUTION_LABEL, RETURN_REASON_LABEL, RETURN_STATUS_LABEL, RETURN_TYPE_LABEL,
  refundLimit, suggestNoPickup,
} from "@/lib/orders/returns";
import {
  approveReturn, closeReturn, createReturnReplacement, markReturnPickedUp, receiveReturn, refundReturn, rejectReturn, saveReturnNote, scheduleReturnPickup,
} from "../../../returnActions";

export const metadata = { title: "Return request" };

export default async function ReturnDetail({ params }: { params: Promise<{ id: string }> }) {
  const me = await pageGuard("orders");
  const { id } = await params;
  const r = await db.returnRequest.findUnique({
    where: { id },
    include: { items: true, photos: true, user: { select: { id: true, name: true, phone: true } }, order: { include: { items: true } } },
  });
  if (!r) notFound();
  const since90 = new Date(Date.now() - 90 * 86_400_000);
  const [pastAll, past90, exchangeVariants, replacement, events, creditNotes] = await Promise.all([
    db.returnRequest.count({ where: { userId: r.userId, id: { not: r.id } } }),
    db.returnRequest.count({ where: { userId: r.userId, createdAt: { gte: since90 } } }),
    db.variant.findMany({ where: { id: { in: r.items.map((i) => i.exchangeVariantId).filter((x): x is string => !!x) } }, include: { product: { select: { name: true } } } }),
    r.replacementOrderId ? db.order.findUnique({ where: { id: r.replacementOrderId }, select: { id: true, number: true, status: true } }) : null,
    db.orderEvent.findMany({ where: { orderId: r.orderId, note: { contains: r.number } }, orderBy: { createdAt: "desc" } }),
    db.creditNote.findMany({ where: { returnId: r.id }, orderBy: { createdAt: "asc" }, select: { id: true, number: true, totalPaise: true } }),
  ]);
  const frequent = past90 > FREQUENT_RETURNER;
  const limit = await refundLimit(r);
  const orderLeft = refundable(r.order);
  const o = r.order;
  const s = r.status;
  const awaitingGoods = r.pickupNeeded && ["APPROVED", "PICKUP_SCHEDULED", "PICKED_UP"].includes(s);
  const canResolve = (s === "APPROVED" && !r.pickupNeeded) || s === "RECEIVED";
  const canRefund = canResolve || (s === "REPLACED" && r.type === "EXCHANGE" && limit.max > 0);
  const canReplace = canResolve && r.type !== "RETURN";
  const suggestedNoPickup = suggestNoPickup(r.reason, limit.max);
  const canBookCourier = courierBookingAvailable();
  const prefill = r.resolution === "POINTS" ? limit.max : Math.min(limit.max, orderLeft);
  const defaultMethod = r.resolution === "POINTS" ? "POINTS" : o.paymentMethod === "WALLET" || r.resolution === "WALLET" ? "WALLET" : o.paymentMethod === "COD" ? "UPI" : "SOURCE";

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/admin/returns" className="text-sm text-ink-soft hover:underline">← Returns</Link>
          <h1 className="page-title">{r.number} <span className="text-base font-normal text-ink-soft">· {RETURN_TYPE_LABEL[r.type]}</span></h1>
          <p className="text-sm text-ink-soft">
            Raised {r.createdAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} for order{" "}
            <Link href={`/admin/orders/${o.id}`} className="font-semibold text-leaf-700 underline">{o.number}</Link> ({ORDER_STATUS_LABEL[o.status] ?? o.status}, {o.paymentMethod === "COD" ? "cash on delivery" : "paid online"})
          </p>
        </div>
        <span className="pill bg-leaf-100 px-3 py-1 text-sm text-leaf-800">{RETURN_STATUS_LABEL[s] ?? s}</span>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="grid content-start gap-6">
          <section className="card grid gap-3 p-5 text-sm">
            <h2 className="font-bold">What the customer said</h2>
            <p><b>{RETURN_REASON_LABEL[r.reason] ?? r.reason}</b>{r.note ? ` · “${r.note}”` : ""}</p>
            <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
              <dt className="text-ink-soft">Wants</dt><dd>{RETURN_TYPE_LABEL[r.type]}{r.resolution ? ` · ${RESOLUTION_LABEL[r.resolution]}` : ""}</dd>
              {r.refundUpi && (<><dt className="text-ink-soft">UPI for refund</dt><dd className="font-mono">{r.refundUpi}</dd></>)}
              <dt className="text-ink-soft">Pickup</dt><dd>{r.pickupNeeded ? "Needed" : "Not needed (customer keeps the item)"}{r.pickupAwb ? ` · ${r.pickupCourier} AWB ${r.pickupAwb}` : ""}{r.pickupDate ? ` · ${r.pickupDate.toLocaleDateString("en-IN")}` : ""}</dd>
              {r.qcResult && (<><dt className="text-ink-soft">Check</dt><dd className={r.qcResult === "FAIL" ? "text-red-700" : "text-leaf-700"}>{r.qcResult === "PASS" ? "Passed" : "Failed"}{r.qcNote ? ` · ${r.qcNote}` : ""}{r.restocked ? " · restocked" : ""}</dd></>)}
              {r.decidedBy && (<><dt className="text-ink-soft">Decided by</dt><dd className="tnum">{r.decidedBy} · {r.decidedAt?.toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}</dd></>)}
              {replacement && (<><dt className="text-ink-soft">Replacement</dt><dd><Link href={`/admin/orders/${replacement.id}`} className="font-semibold text-leaf-700 underline">{replacement.number}</Link> · {ORDER_STATUS_LABEL[replacement.status]}</dd></>)}
              {r.refundPaise > 0 && ["REFUNDED", "CLOSED", "REPLACED"].includes(s) && r.resolution !== "REPLACEMENT" && (<><dt className="text-ink-soft">Refunded</dt><dd className="tnum">{rupees(r.refundPaise, { decimals: true })}</dd></>)}
              {r.type === "EXCHANGE" && s === "REPLACED" && r.refundPaise > 0 && (<><dt className="text-ink-soft">Difference refunded</dt><dd className="tnum">{rupees(r.refundPaise, { decimals: true })}</dd></>)}
              {creditNotes.length > 0 && (<><dt className="text-ink-soft">GST credit note</dt><dd className="tnum">{creditNotes.map((c, i) => <span key={c.id}>{i ? ", " : ""}<Link href={`/invoice/credit-note/${c.id}`} target="_blank" className="font-mono text-leaf-700 underline">{c.number}</Link> ({rupees(c.totalPaise, { decimals: true })})</span>)}</dd></>)}
            </dl>
          </section>

          <section className="card overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
                <tr><th className="px-4 py-3">Item</th><th className="text-right">Ordered</th><th className="text-right">Returning</th><th className="px-4 text-right">Unit price</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {r.items.map((it) => {
                  const oi = o.items.find((i) => i.id === it.orderItemId);
                  const ex = exchangeVariants.find((v) => v.id === it.exchangeVariantId);
                  return (
                    <tr key={it.id}>
                      <td className="px-4 py-3">{oi?.productName ?? "Unknown item"}<span className="block text-xs text-ink-faint">{oi?.variantLabel} · {oi?.sku}</span>
                        {ex && <span className="block text-xs text-leaf-700">Exchange for {ex.product.name} · {ex.label} ({rupees(ex.pricePaise)})</span>}</td>
                      <td className="tnum text-right">{oi?.qty}</td>
                      <td className="tnum text-right font-semibold">{it.qty}</td>
                      <td className="tnum px-4 text-right">{oi ? rupees(oi.unitPaise) : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="border-t border-line px-4 py-3 text-xs text-ink-soft">
              Policy refund: <b className="tnum text-ink">{rupees(limit.max, { decimals: true })}</b> ({limit.why}){limit.pointsBack ? ` · plus ${limit.pointsBack} points the customer used on the order, returned as points` : ""}.
              {" "}Order payment left to refund: <span className="tnum">{rupees(orderLeft, { decimals: true })}</span>.
            </p>
          </section>

          <section className="card grid gap-3 p-5">
            <h2 className="font-bold">Photos</h2>
            {r.photos.length === 0 ? <p className="text-sm text-ink-soft">No photos sent.</p> : (
              <div className="flex flex-wrap gap-3">
                {r.photos.map((p, n) => (
                  <a key={p.id} href={`/api/media/returns/${p.fileName}`} target="_blank" rel="noopener" className="block h-36 w-36 overflow-hidden rounded-lg border border-line hover:border-leaf-500">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/media/returns/${p.fileName}`} alt={`Customer photo ${n + 1} for ${r.number}`} className="h-full w-full object-cover" />
                  </a>
                ))}
              </div>
            )}
          </section>

          <section className="card grid gap-3 p-5 text-sm">
            <h2 className="font-bold">History</h2>
            {events.length === 0 && <p className="text-ink-soft">Nothing yet.</p>}
            <ol className="grid gap-2">
              {events.map((e) => (
                <li key={e.id} className="flex gap-3">
                  <span className="tnum w-36 shrink-0 text-xs text-ink-faint">{e.createdAt.toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}</span>
                  <span>{e.note} <span className="text-xs text-ink-faint">by {e.actor}</span></span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <div className="grid content-start gap-6">
          <section className="card grid gap-1 p-5 text-sm">
            <h2 className="font-bold">Customer</h2>
            <p>{r.user.name ?? o.shipName} · <span className="tnum">{r.user.phone}</span></p>
            <p className="text-ink-soft">{o.shipLine1}{o.shipLine2 ? `, ${o.shipLine2}` : ""}, {o.shipCity}, {o.shipState} {o.shipPincode}</p>
            <p className="mt-1">{pastAll === 0 ? "First return request." : `${pastAll} earlier request${pastAll === 1 ? "" : "s"} · ${past90} in the last 90 days (incl. this one).`}</p>
            {frequent && <p className="mt-1 rounded-lg bg-red-50 px-3 py-2 font-semibold text-red-800">Frequent returner: more than {FREQUENT_RETURNER} requests in 90 days. Check photos carefully.</p>}
          </section>

          {s === "REQUESTED" && (
            <>
              <section className="card grid gap-3 p-5">
                <h2 className="font-bold">Approve</h2>
                <ActionForm action={approveReturn} submitLabel="Approve request" pendingLabel="Approving…">
                  <input type="hidden" name="id" value={r.id} />
                  <fieldset className="grid gap-2 text-sm">
                    <legend className="label">Pickup</legend>
                    <label className={`flex items-start gap-2 ${canBookCourier ? "" : "text-ink-faint"}`}><input type="radio" name="pickup" value="book" defaultChecked={canBookCourier && !suggestedNoPickup} disabled={!canBookCourier} className="mt-0.5" /> Book a reverse pickup with the courier now{!canBookCourier && " (courier booking isn't connected yet)"}</label>
                    <label className="flex items-start gap-2"><input type="radio" name="pickup" value="manual" defaultChecked={!canBookCourier && !suggestedNoPickup} className="mt-0.5" /> Pickup already arranged (enter courier and AWB)</label>
                    <label className="flex items-start gap-2"><input type="radio" name="pickup" value="none" defaultChecked={suggestedNoPickup} className="mt-0.5" /> No pickup: customer keeps / throws away the item</label>
                    {suggestedNoPickup && <p className="rounded-lg bg-grain-50 px-3 py-2 text-xs text-grain-700">Suggested: no pickup ({r.reason === "MISSING_ITEM" ? "nothing to collect" : `damaged/expired food under ${rupees(NO_PICKUP_BELOW_PAISE)}`}).</p>}
                  </fieldset>
                  <div className="grid grid-cols-2 gap-2">
                    <input name="courier" className="input" placeholder="Courier (if arranged)" aria-label="Pickup courier" maxLength={60} />
                    <input name="awb" className="input" placeholder="Pickup AWB" aria-label="Pickup AWB" maxLength={60} />
                  </div>
                  <input name="note" className="input" placeholder="Internal note (optional)" aria-label="Internal note" maxLength={300} />
                </ActionForm>
              </section>
              <section className="card grid gap-3 p-5">
                <h2 className="font-bold">Reject</h2>
                <ActionForm action={rejectReturn} submitLabel="Reject request" pendingLabel="Rejecting…" buttonClass="btn-ghost text-red-700">
                  <input type="hidden" name="id" value={r.id} />
                  <label htmlFor="rej" className="label">Reason (sent to the customer)</label>
                  <textarea id="rej" name="reason" className="input min-h-20" required minLength={5} maxLength={300} placeholder="e.g. The photo shows an opened pack, which we can't take back for a change of mind." />
                </ActionForm>
              </section>
            </>
          )}

          {s === "APPROVED" && r.pickupNeeded && (
            <section className="card grid gap-3 p-5">
              <h2 className="font-bold">Pickup</h2>
              <ActionForm action={scheduleReturnPickup} submitLabel="Book pickup / save AWB" pendingLabel="Booking…">
                <input type="hidden" name="id" value={r.id} />
                <p className="text-xs text-ink-faint">Leave both blank to book a reverse pickup through the courier integration.</p>
                <div className="grid grid-cols-2 gap-2">
                  <input name="courier" className="input" placeholder="Courier" aria-label="Pickup courier" maxLength={60} />
                  <input name="awb" className="input" placeholder="AWB" aria-label="Pickup AWB" maxLength={60} />
                </div>
              </ActionForm>
            </section>
          )}

          {s === "PICKUP_SCHEDULED" && (
            <section className="card grid gap-3 p-5">
              <h2 className="font-bold">Pickup</h2>
              <ActionForm action={markReturnPickedUp} submitLabel="Mark picked up" pendingLabel="Saving…">
                <input type="hidden" name="id" value={r.id} />
                <p className="text-sm text-ink-soft">{r.pickupCourier} · AWB <span className="font-mono">{r.pickupAwb}</span></p>
              </ActionForm>
            </section>
          )}

          {awaitingGoods && (
            <section className="card grid gap-3 p-5">
              <h2 className="font-bold">Received at warehouse</h2>
              <ActionForm action={receiveReturn} submitLabel="Mark received" pendingLabel="Saving…">
                <input type="hidden" name="id" value={r.id} />
                <fieldset className="flex gap-4 text-sm">
                  <legend className="label">Quality check</legend>
                  <label className="flex items-center gap-2"><input type="radio" name="qc" value="PASS" defaultChecked /> Passed</label>
                  <label className="flex items-center gap-2"><input type="radio" name="qc" value="FAIL" /> Failed</label>
                </fieldset>
                <input name="qcNote" className="input" placeholder="What did you find? (needed if failed)" aria-label="Check note" maxLength={300} />
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="restock" className="mt-0.5" /> Put good units back in stock (only if the check passed, the seal is intact, and the batch isn’t recalled or near expiry)</label>
              </ActionForm>
            </section>
          )}

          {canRefund && !roleCanRefund(me.role) && <p className="card p-5 text-sm text-ink-soft">Refunds are recorded by a manager, accounts or support.</p>}
          {canRefund && roleCanRefund(me.role) && (
            <section className="card grid gap-3 p-5">
              <h2 className="font-bold">{s === "REPLACED" ? "Refund the exchange difference" : "Refund"}</h2>
              {r.qcResult === "FAIL" && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">The returned items failed the check. Refund only if it was our or the courier’s fault; otherwise close the request with a reason.</p>}
              <ActionForm action={refundReturn} submitLabel="Record refund" pendingLabel="Saving…" buttonClass="btn-primary">
                <input type="hidden" name="id" value={r.id} />
                <label htmlFor="rf-amt" className="label">Amount in ₹ (policy maximum {rupees(limit.max, { decimals: true })})</label>
                <input id="rf-amt" name="amount" type="number" step="0.01" min={0.01} max={(limit.max / 100).toFixed(2)} defaultValue={(prefill / 100).toFixed(2)} className="input tnum" required />
                <label htmlFor="rf-m" className="label">Paid by</label>
                <select id="rf-m" name="method" className="input" defaultValue={defaultMethod}>
                  {o.paymentMethod !== "COD" && o.paymentMethod !== "WALLET" && <option value="SOURCE">Original payment (gateway refund)</option>}
                  <option value="UPI">UPI{r.refundUpi ? ` to ${r.refundUpi}` : ""}</option>
                  <option value="BANK">Bank transfer</option>
                  <option value="WALLET">Store wallet (instant)</option>
                  <option value="POINTS">Club points (+{POINTS_BONUS_PCT}% bonus)</option>
                </select>
                <label htmlFor="rf-ref" className="label">Reference</label>
                <input id="rf-ref" name="reference" className="input" placeholder="Gateway refund id / UTR (not needed for points or wallet)" maxLength={80} />
                <p className="text-xs text-ink-faint">Money refunds are recorded on the order (same as the order page) and the order moves to Refunded when nothing is left to refund. Points and store wallet refunds are added at once. A GST credit note for the returned items is issued automatically.{o.walletPaise > 0 && o.paymentMethod !== "WALLET" ? ` Up to ${rupees(o.walletPaise, { decimals: true })} paid from the store wallet goes back to the wallet first.` : ""}</p>
              </ActionForm>
            </section>
          )}

          {canReplace && (
            <section className="card grid gap-3 p-5">
              <h2 className="font-bold">{r.type === "EXCHANGE" ? "Send the exchange" : "Send a replacement"}</h2>
              <ActionForm action={createReturnReplacement} submitLabel="Create ₹0 replacement order" pendingLabel="Creating…">
                <input type="hidden" name="id" value={r.id} />
                <p className="text-sm text-ink-soft">Creates a confirmed, ₹0 order to the same address with the {r.type === "EXCHANGE" ? "chosen packs" : "same items"}, taking stock from the earliest-expiry batches.</p>
              </ActionForm>
            </section>
          )}

          {!["REQUESTED", "REJECTED", "CANCELLED", "CLOSED"].includes(s) && (
            <section className="card grid gap-3 p-5">
              <h2 className="font-bold">Close</h2>
              <ActionForm action={closeReturn} submitLabel={["REFUNDED", "REPLACED"].includes(s) ? "Close request" : "Close without refund"} pendingLabel="Closing…" buttonClass="btn-ghost">
                <input type="hidden" name="id" value={r.id} />
                <input name="note" className="input" placeholder={["REFUNDED", "REPLACED"].includes(s) ? "Note (optional)" : "Reason (sent to the customer)"} aria-label="Closing note" maxLength={300} />
              </ActionForm>
            </section>
          )}

          <section className="card grid gap-3 p-5">
            <h2 className="font-bold">Staff note</h2>
            <ActionForm action={saveReturnNote} submitLabel="Save note" buttonClass="btn-ghost">
              <input type="hidden" name="id" value={r.id} />
              <label htmlFor="sn" className="sr-only">Staff note</label>
              <textarea id="sn" name="note" className="input min-h-16" defaultValue={r.staffNote ?? ""} maxLength={300} />
              <p className="text-xs text-ink-faint">{s === "REJECTED" ? "Shown to the customer as the rejection reason." : "Internal only."}</p>
            </ActionForm>
          </section>
        </div>
      </div>
    </div>
  );
}
