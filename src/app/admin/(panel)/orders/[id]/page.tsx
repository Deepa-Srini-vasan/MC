import { orderBalance } from "@/lib/b2b/b2b";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { ORDER_STATUS_LABEL, NEXT_STATUSES } from "@/lib/orders/orders";
import { updateOrderStatus, addOrderNote, recordPayment, saveTaxDocs } from "../../../actions";
import { B2B_PAYMENT_LABEL } from "@/lib/b2b/b2b";
import { pageGuard } from "../../guard";
import { canRefund as roleCanRefund, canWorkOrders, NO_ORDER_WORK } from "@/lib/orders/refundLimits";
import { INDIAN_STATES } from "@/lib/shipping/shipping";
import { updateShippingAddress, recordRefund, resendOrderUpdate } from "../../../orderActions";
import { ActionForm } from "../ActionForm";
import { ItemPhoto } from "../ItemPhoto";
import { ADDRESS_EDITABLE, refundable, amountReceived, REFUND_METHODS, REFUND_NOTE_PREFIX, CUSTOMER_MESSAGE_STATUSES, refundMethodLabel } from "../helpers";
import { CN_REASON_LABEL } from "@/lib/finance/creditNotes";
import { SOURCE_LABEL } from "../filters";
import { ShipmentCard } from "./ShipmentCard";
import { LocalDeliveryCard } from "./LocalDeliveryCard";
import { getSettings } from "@/lib/core/settings";
import { flagLabel, parseFlags } from "@/lib/orders/codRisk";
import { RiskBadge } from "../../cod-risk/RiskBadge";
import { parseOffersApplied } from "@/lib/marketing/offers";
import { CANCEL_REASONS, CANCEL_REASON_LABEL, CANCELLED_BY_LABEL } from "@/lib/orders/orderSelfServiceRules";
import { describeUtm } from "@/lib/marketing/utm";
import { orderSlotLabel } from "@/lib/shipping/localBooking";
import { addTagToOrder, removeTagFromOrder, setOrderPriority, cancelDuplicateOrder, clearDuplicateFlag } from "../../../orderTagActions";
import { PRIORITY_LABEL, tagClass } from "@/lib/orders/orderTags";
import { PriorityMark } from "../TagPills";
import { orderShipsFrom } from "@/lib/inventory/warehouses";
import { SplitMergeCard } from "./SplitMergeCard";
import { shipsFromLabel } from "@/lib/inventory/warehouseRules";
import { gatewayRefundPlan } from "@/lib/payments/gatewayRefunds";
import { isShortDated, daysLeft } from "@/lib/catalog/shelfLifeRules";
import { MANUAL_COURIERS } from "@/lib/shipping/courier/manualCouriers";
import { courierBookingAvailable } from "@/lib/shipping/courier";
import { paymentStatusLabel } from "@/lib/orders/paymentStatus";

export default async function OrderDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await pageGuard("orders");
  const { id } = await params;
  const sp = await searchParams;
  const notice = typeof sp.notice === "string" ? sp.notice.slice(0, 300) : null;
  const o = await db.order.findUnique({
    where: { id },
    include: {
      user: true,
      business: true,
      payments: { orderBy: { receivedAt: "asc" } },
      items: { include: { allocations: { include: { batch: true } }, variant: { select: { product: { select: { id: true, imageUrl: true, imageColor: true } } } } } },
      events: { orderBy: { createdAt: "desc" } },
      tags: { orderBy: { createdAt: "asc" }, include: { tag: true } },
    },
  });
  if (!o) notFound();
  const shipsFrom = await orderShipsFrom(o.id);
  const multiWarehouse = (await db.warehouse.count()) > 1;
  const [allTags, dupOf] = await Promise.all([
    db.orderTag.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    o.duplicateOfId ? db.order.findUnique({ where: { id: o.duplicateOfId }, select: { id: true, number: true, status: true, createdAt: true, totalPaise: true, paymentMethod: true } }) : null,
  ]);
  const tagIds = new Set(o.tags.map((t) => t.tagId));
  const dupOpen = o.duplicateCheck === "FLAGGED" && !["CANCELLED", "REFUNDED"].includes(o.status);
  const dupCancellable = ["PENDING_PAYMENT", "COD_CONFIRM", "CONFIRMED", "PACKED"].includes(o.status);
  const creditNotes = await db.creditNote.findMany({ where: { orderId: o.id }, orderBy: { createdAt: "asc" }, select: { id: true, number: true, reason: true, totalPaise: true, createdAt: true } });
  const returns = await db.returnRequest.findMany({ where: { orderId: o.id }, orderBy: { createdAt: "desc" }, select: { id: true, number: true, type: true, reason: true, status: true, createdAt: true } });
  const next = (NEXT_STATUSES[o.status] ?? []).filter(
    (s) =>
      !(o.status === "CANCELLED" && s === "REFUNDED" && o.paymentStatus !== "REFUND_PENDING") &&
      // Bank-transfer orders are confirmed by recording the payment, not by hand.
      !((o.paymentMethod === "BANK_TRANSFER" || o.paymentMethod === "ADVANCE") && o.status === "PENDING_PAYMENT" && s === "CONFIRMED"),
  );
  const ewayMissing = o.needsEwayBill && !o.ewayBillNo;
  const canBookCourier = courierBookingAvailable();
  const canRefund = refundable(o);
  const gwPlan = canRefund > 0 ? await gatewayRefundPlan(o) : null;
  const gwRefund = gwPlan && !("error" in gwPlan) ? gwPlan : null;
  const refunds = o.events.filter((e) => e.note?.startsWith(REFUND_NOTE_PREFIX));
  const refundCanMove = NEXT_STATUSES[o.status]?.includes("REFUNDED");
  // Cancelled orders keep their invoice only when they were paid and a credit note cancelled it.
  const printable = o.status !== "PENDING_PAYMENT" && (o.status !== "CANCELLED" || (await db.creditNote.count({ where: { orderId: o.id } })) > 0);
  const riskSettings = o.paymentMethod === "COD" ? await getSettings() : null;
  const minShelfDays = ["CONFIRMED", "PACKED"].includes(o.status) ? (await getSettings()).minShelfLifeDays : 0;
  const shelfNow = new Date();
  const isGift = o.giftWrap || !!o.giftMessage || !!o.giftFrom;
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/admin/orders" className="text-sm text-ink-soft hover:underline">← Orders</Link>
          <h1 className="page-title">{o.number}</h1>
          <p className="text-sm text-ink-soft">{o.createdAt.toLocaleString("en-IN")} · {o.paymentMethod === "COD" ? "Cash on delivery" : o.paymentMethod === "ONLINE" ? "Online" : B2B_PAYMENT_LABEL[o.paymentMethod] ?? o.paymentMethod} · {paymentStatusLabel(o.paymentStatus)}</p>
          <p className="text-sm text-ink-soft">
            Source: <b className="text-ink">{SOURCE_LABEL[o.source] ?? o.source}</b>
            {o.createdBy && <> · entered by <span className="tnum">{o.createdBy}</span></>}
            {(describeUtm(o) || o.landingRef) && (
              <> · Came from: <b className="text-ink">{describeUtm(o) ?? "–"}</b>
                {(o.landingRef || o.hasGclid || o.hasFbclid) && <span className="text-ink-faint"> ({[o.landingRef && `via ${o.landingRef}`, o.hasGclid && "Google Ads click", o.hasFbclid && "Facebook/Instagram click"].filter(Boolean).join(", ")})</span>}
              </>
            )}
            {o.refundedPaise > 0 && <> · <span className="text-red-700">refunded {rupees(o.refundedPaise, { decimals: true })}</span></>}
          </p>
        </div>
        <span className="flex flex-wrap items-center gap-2">
          {o.addressChangedAt && <span className="pill bg-grain-100 px-3 py-1 text-sm text-grain-700" title={`Changed ${o.addressChangedAt.toLocaleString("en-IN")}`}>Address changed by customer</span>}
          {isGift && <span className="pill bg-grain-100 px-3 py-1 text-sm text-grain-700"><span aria-hidden>🎁 </span>Gift{o.giftWrap ? " · wrap" : ""}</span>}
          {o.deliveryMode === "LOCAL" && <span className="pill bg-sky-100 px-3 py-1 text-sm text-ink">Own delivery · {orderSlotLabel(o)}</span>}
          {o.express && <span className="pill bg-amber-200 px-3 py-1 text-sm font-bold text-ink" title="The customer paid for express delivery: book it on the courier's express service">Express delivery</span>}
          <PriorityMark priority={o.priority} />
          <span className="pill bg-leaf-100 px-3 py-1 text-sm text-leaf-800">{ORDER_STATUS_LABEL[o.status]}</span>
          {/* Same links as the "Print & notify" card, kept at the top: on phones that card is far down the page. */}
          <details className="relative">
            <summary className="btn-ghost cursor-pointer list-none px-3 py-1.5 text-sm [&::-webkit-details-marker]:hidden">Print <span aria-hidden="true">▾</span></summary>
            <div className="card absolute right-0 z-20 mt-2 grid w-48 gap-1 p-2 text-sm">
              <Link href={`/admin/print/order-sheet?ids=${o.id}`} target="_blank" className="rounded-lg bg-leaf-50 px-3 py-2 font-semibold text-leaf-800 hover:bg-leaf-100">Full order sheet</Link>
              {printable && <Link href={`/invoice/${o.number}`} target="_blank" className="rounded-lg px-3 py-2 hover:bg-leaf-50">Invoice</Link>}
              <Link href={`/admin/print/packing-slip?ids=${o.id}`} target="_blank" className="rounded-lg px-3 py-2 hover:bg-leaf-50">Packing slip</Link>
              <Link href={`/admin/print/label?ids=${o.id}`} target="_blank" className="rounded-lg px-3 py-2 hover:bg-leaf-50">Shipping label</Link>
              {isGift && <Link href={`/admin/print/gift-card?ids=${o.id}`} target="_blank" className="rounded-lg px-3 py-2 hover:bg-leaf-50">Gift message card</Link>}
            </div>
          </details>
        </span>
      </div>

      {notice && <p role="status" className="rounded-lg border border-leaf-200 bg-leaf-50 px-4 py-3 text-sm text-leaf-800">{notice}</p>}

      {dupOpen && (
        <section className="card grid gap-3 border-2 border-red-300 bg-red-50 p-4 text-sm" aria-labelledby="dup-h">
          <h2 id="dup-h" className="font-bold text-red-800"><span aria-hidden>⚠ </span>Possible duplicate order</h2>
          <p>
            <b>{o.number}</b> looks like{" "}
            {dupOf ? <><Link href={`/admin/orders/${dupOf.id}`} className="font-semibold text-leaf-700 underline">{dupOf.number}</Link> ({ORDER_STATUS_LABEL[dupOf.status] ?? dupOf.status}, {rupees(dupOf.totalPaise)}, placed {Math.max(1, Math.round((o.createdAt.getTime() - dupOf.createdAt.getTime()) / 60_000))} min earlier)</> : "an earlier order"}:
            {" "}same customer or the same delivery phone and pincode, with nearly the same items. Check with the customer before confirming or packing.
            {o.paymentMethod === "COD" && " It won't be confirmed in bulk until you decide."}
          </p>
          {canWorkOrders(me.role) && <div className="flex flex-wrap gap-2">
            {dupCancellable && (
              <form action={cancelDuplicateOrder}>
                <input type="hidden" name="orderId" value={o.id} />
                <button className="btn-ghost px-4 text-red-700">Cancel this duplicate ({o.number})</button>
              </form>
            )}
            <form action={clearDuplicateFlag}>
              <input type="hidden" name="orderId" value={o.id} />
              <button className="btn-ghost px-4">Not a duplicate</button>
            </form>
          </div>}
          {dupCancellable && ["PAID", "PART_PAID"].includes(o.paymentStatus) && <p className="text-xs text-ink-soft">Money was received on this order: cancelling moves it to refund pending, then record the refund in the Refunds box as usual.</p>}
        </section>
      )}

      {o.cancelledBy && ["CANCELLED", "REFUNDED"].includes(o.status) && (
        <section className="card grid gap-1 border-red-200 bg-red-50 p-4 text-sm" aria-label="Cancellation">
          <p>
            <b>Cancelled by {(CANCELLED_BY_LABEL[o.cancelledBy] ?? o.cancelledBy).toLowerCase()}</b>
            {o.cancelReason && <> — {CANCEL_REASON_LABEL[o.cancelReason] ?? o.cancelReason}</>}
            {o.cancelNote && <span className="text-ink-soft"> · “{o.cancelNote}”</span>}
          </p>
          {o.cancelRefundTo && (
            <p className="text-ink-soft">
              Refund choice: <b className="text-ink">{o.cancelRefundTo === "WALLET" ? "instant refund to store wallet" : "back to original payment (5–7 working days promised)"}</b>
              {o.cancelRefundTo === "ORIGINAL" && o.paymentStatus === "REFUND_PENDING" && " — record the refund below once sent."}
              {o.cancelRefundTo === "WALLET" && o.paymentStatus === "REFUND_PENDING" && " — the instant refund did not complete; see the history and refund by hand."}
            </p>
          )}
        </section>
      )}

      {isGift && (
        <section className="card grid gap-2 border-grain-300 bg-grain-50 p-5 text-sm" aria-labelledby="gift-h">
          <h2 id="gift-h" className="font-bold"><span aria-hidden>🎁 </span>Gift order</h2>
          <p>
            {o.giftWrap ? <b>Gift wrap the parcel.</b> : "No gift wrap."} Include the printed message card. Prices are hidden on the packing slip; don’t put the invoice in the box.
          </p>
          {o.giftMessage ? <blockquote className="whitespace-pre-line rounded-lg bg-white px-4 py-3 italic">“{o.giftMessage}”</blockquote> : <p className="text-ink-soft">No message (card shows the sender only).</p>}
          {o.giftFrom && <p>From: <b>{o.giftFrom}</b></p>}
          <Link href={`/admin/print/gift-card?ids=${o.id}`} target="_blank" className="btn-ghost justify-self-start px-3">Print message card</Link>
        </section>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <div className="grid content-start gap-6">
          <section className="card overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
                <tr><th className="px-4 py-3">Item</th><th>SKU</th><th>Pick from batch</th><th className="text-right">Qty</th><th className="px-4 text-right">Amount</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {o.items.map((i) => (
                  <tr key={i.id}>
                    <td className="px-4 py-3"><span className="flex items-center gap-3"><ItemPhoto photo={{ name: i.productName, ...i.variant.product }} className="h-14 w-14" /><span>{i.productName}{i.isFreeGift && <span className="pill ml-2 bg-grain-100 text-grain-700">Free gift</span>}<span className="block text-xs text-ink-faint">{i.variantLabel}</span></span></span></td>
                    <td className="font-mono text-xs">{i.sku}</td>
                    <td className="text-xs">{i.allocations.map((a) => <span key={a.id} className="block"><span className="font-mono">{a.batch.batchNo}</span> × {a.qty} <span className="text-ink-faint">(exp {a.batch.expiryDate.toLocaleDateString("en-IN")})</span>{isShortDated(a.batch.expiryDate, shelfNow, minShelfDays) && <span className="pill ml-1 bg-red-100 text-red-800" title={`Below the ${minShelfDays}-day minimum shelf life: this order can't ship until the packs are swapped`}>{daysLeft(a.batch.expiryDate, shelfNow)} days left</span>}</span>)}
                      {i.allocations.length === 0 && <span className="text-ink-faint">released</span>}</td>
                    <td className="tnum text-right">{i.qty}</td>
                    <td className="tnum px-4 text-right">{rupees(i.linePaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <dl className="tnum grid gap-1 border-t border-line p-4 text-sm sm:ml-auto sm:max-w-xs">
              <div className="flex justify-between"><dt>Subtotal</dt><dd>{rupees(o.subtotalPaise)}</dd></div>
              {parseOffersApplied(o.offersApplied).map((x, n) => (
                <div key={`${x.id}-${n}`} className="flex justify-between gap-3"><dt><Link href={x.type === "BOX" ? `/admin/bundles/${x.id}` : `/admin/offers/${x.id}`} className="underline decoration-dotted">{x.type === "BOX" ? "Box" : "Offer"}: {x.label}</Link></dt><dd>{x.giftVariantId ? "free gift" : `−${rupees(x.discountPaise)}`}</dd></div>
              ))}
              {o.discountPaise - o.offerDiscountPaise > 0 && <div className="flex justify-between"><dt>Discount{o.couponCode ? ` (${o.couponCode})` : ""}</dt><dd>−{rupees(o.discountPaise - o.offerDiscountPaise)}</dd></div>}
              <div className="flex justify-between"><dt>Shipping</dt><dd>{rupees(o.shippingPaise)}</dd></div>
              {o.codFeePaise > 0 && <div className="flex justify-between"><dt>COD fee</dt><dd>{rupees(o.codFeePaise)}</dd></div>}
              {o.giftWrap && <div className="flex justify-between"><dt>Gift wrap</dt><dd>{o.giftWrapPaise ? rupees(o.giftWrapPaise) : "Free"}</dd></div>}
              <div className="flex justify-between font-bold"><dt>Total</dt><dd>{rupees(o.totalPaise)}</dd></div>
              <div className="flex justify-between text-xs text-ink-faint"><dt>GST included</dt><dd>{rupees(o.taxPaise, { decimals: true })}</dd></div>
              {o.walletPaise > 0 && (
                <div className="flex justify-between border-t border-line pt-1 text-leaf-700"><dt>{o.paymentMethod === "WALLET" ? "Paid in full from store wallet" : "Paid from store wallet"}</dt><dd>{rupees(o.walletPaise)}</dd></div>
              )}
              {o.paymentMethod === "COD" && o.codAdvancePaise > 0 && (
                <>
                  <div className="flex justify-between border-t border-line pt-1"><dt>Advance {o.codAdvancePaid ? "paid online" : "due online"}</dt><dd className={o.codAdvancePaid ? "" : "text-grain-700"}>{rupees(o.codAdvancePaise)}</dd></div>
                  <div className="flex justify-between font-semibold"><dt>{o.paymentStatus === "PAID" ? "Collected on delivery" : "To collect on delivery"}</dt><dd>{rupees(Math.max(0, o.totalPaise - o.amountPaidPaise))}</dd></div>
                  {o.codAdvanceRef && <div className="flex justify-between text-xs text-ink-faint"><dt>Advance ref</dt><dd className="font-mono">{o.codAdvanceRef}</dd></div>}
                </>
              )}
            </dl>
          </section>

          <ShipmentCard orderId={o.id} />
          <LocalDeliveryCard orderId={o.id} />
          {returns.length > 0 && (
            <section className="card grid gap-2 p-5 text-sm" aria-labelledby="order-returns-h">
              <h2 id="order-returns-h" className="font-bold">Returns & exchanges</h2>
              {returns.map((r) => (
                <p key={r.id} className="flex flex-wrap items-center justify-between gap-2">
                  <Link href={`/admin/returns/${r.id}`} className="font-semibold text-leaf-700 underline">{r.number}</Link>
                  <span className="text-ink-soft">{r.type.toLowerCase()} · {r.reason.toLowerCase().replace(/_/g, " ")} · {r.createdAt.toLocaleDateString("en-IN")}</span>
                  <span className="pill bg-leaf-100 text-leaf-800">{r.status.toLowerCase().replace(/_/g, " ")}</span>
                </p>
              ))}
            </section>
          )}

          <section className="card grid gap-3 p-5">
            <h2 className="font-bold">History</h2>
            <ol className="grid gap-2 text-sm">
              {o.events.map((e) => (
                <li key={e.id} className="flex gap-3">
                  <span className="tnum w-36 shrink-0 text-xs text-ink-faint">{e.createdAt.toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}</span>
                  <span><b>{ORDER_STATUS_LABEL[e.status]}</b>{e.note ? ` · ${e.note}` : ""} <span className="text-xs text-ink-faint">by {e.actor}</span></span>
                </li>
              ))}
            </ol>
            <form action={addOrderNote} className="flex gap-2">
              <input type="hidden" name="id" value={o.id} />
              <label htmlFor="note" className="sr-only">Internal note</label>
              <input id="note" name="note" className="input" placeholder="Add an internal note" />
              <button className="btn-ghost">Add</button>
            </form>
          </section>
        </div>

        <div className="grid content-start gap-6">
          <section className="card grid gap-3 p-5 text-sm" aria-labelledby="tags-h">
            <h2 id="tags-h" className="font-bold">Tags & priority</h2>
            <div className="flex flex-wrap gap-1.5">
              {o.tags.length === 0 && <span className="text-ink-soft">No tags.</span>}
              {o.tags.map((l) => (
                <form key={l.tagId} action={removeTagFromOrder} className="inline-flex">
                  <input type="hidden" name="orderId" value={o.id} />
                  <input type="hidden" name="tagId" value={l.tagId} />
                  <span className={`pill inline-flex items-center gap-1 !py-0.5 text-xs ${tagClass(l.tag.color)}`} title={l.addedBy === "system" ? "Added automatically" : `Added by ${l.addedBy}`}>
                    {l.tag.name}
                    {canWorkOrders(me.role) && <button className="-mr-1 rounded-full px-1 font-bold leading-none hover:bg-black/10" aria-label={`Remove tag ${l.tag.name}`}>×</button>}
                  </span>
                </form>
              ))}
            </div>
            {canWorkOrders(me.role) && allTags.some((t) => !tagIds.has(t.id)) && (
              <form action={addTagToOrder} className="flex gap-2">
                <input type="hidden" name="orderId" value={o.id} />
                <label htmlFor="add-tag" className="sr-only">Add a tag</label>
                <select id="add-tag" name="tagId" className="input" required defaultValue="">
                  <option value="" disabled>Add a tag…</option>
                  {allTags.filter((t) => !tagIds.has(t.id)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
                <button className="btn-ghost px-3">Add</button>
              </form>
            )}
            {canWorkOrders(me.role) && <form action={setOrderPriority} className="flex items-end gap-2">
              <input type="hidden" name="orderId" value={o.id} />
              <div className="flex-1">
                <label htmlFor="prio" className="label">Priority</label>
                <select id="prio" name="priority" className="input" defaultValue={String(o.priority)}>
                  {Object.entries(PRIORITY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </div>
              <button className="btn-ghost px-3">Set</button>
            </form>}
            <Link href="/admin/orders/tags" className="text-xs text-leaf-700 hover:underline">Manage tags →</Link>
          </section>
          <section className="card grid gap-3 p-5">
            <h2 className="font-bold">Update status</h2>
            {next.length === 0 && <p className="text-sm text-ink-soft">This order is closed.</p>}
            {next.length > 0 && !canWorkOrders(me.role) && <p className="text-sm text-ink-soft">{NO_ORDER_WORK}</p>}
            {/* The last thing that happened was a failed courier booking: say so here, next to the button, not only in the history. */}
            {next.includes("SHIPPED") && o.events[0]?.note?.startsWith("Could not ship:") && (
              <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">{o.events[0].note}</p>
            )}
            {next.includes("SHIPPED") && ewayMissing && (
              <p className="rounded-lg bg-grain-50 px-3 py-2 text-xs text-grain-700">Add the e-way bill number in the Business order panel to enable shipping.</p>
            )}
            {canWorkOrders(me.role) && next.filter((s) => !(s === "SHIPPED" && ewayMissing)).map((s) => (
              <form key={s} action={updateOrderStatus} className="grid gap-2 rounded-lg border border-line p-3">
                <input type="hidden" name="id" value={o.id} />
                <input type="hidden" name="to" value={s} />
                {s === "SHIPPED" && o.deliveryMode === "LOCAL" && (
                  <p className="text-xs text-ink-faint">Own delivery: sends it out with the assigned rider (assign one in the Local delivery box) and WhatsApps the customer a 4-digit delivery code. No courier booking.</p>
                )}
                {s === "SHIPPED" && o.deliveryMode !== "LOCAL" && (
                  <div className="grid grid-cols-2 gap-2">
                    <input name="courier" className="input" placeholder={canBookCourier ? "Courier (optional)" : "Courier"} aria-label="Courier" list="manual-couriers" required={!canBookCourier} />
                    <input name="awb" className="input" placeholder={canBookCourier ? "AWB (optional)" : "AWB / tracking number"} aria-label="AWB number" required={!canBookCourier} />
                    <datalist id="manual-couriers">{MANUAL_COURIERS.map((c) => <option key={c.name} value={c.name} />)}</datalist>
                    <p className="col-span-2 text-xs text-ink-faint">
                      {canBookCourier
                        ? <>Booked with The Professional Couriers (TPC) or another courier without an integration? Enter the courier and consignment number: the customer gets the number and a link to the courier&apos;s tracking page. Leave both blank to book through the courier integration.</>
                        : <>Courier booking isn&apos;t connected yet, so book the parcel with your courier and enter the courier name and AWB here. The customer gets the number and a link to the courier&apos;s tracking page.</>}
                    </p>
                  </div>
                )}
                {s === "CANCELLED" && (
                  <select name="cancelReason" className="input" aria-label="Cancellation reason" defaultValue="">
                    <option value="">Reason (optional)</option>
                    {CANCEL_REASONS.map((r) => <option key={r} value={r}>{CANCEL_REASON_LABEL[r]}</option>)}
                  </select>
                )}
                <input name="note" className="input" placeholder="Note (optional)" aria-label="Note" />
                <button className={s === "CANCELLED" || s === "RTO" ? "btn-ghost text-red-700" : "btn-primary"}>{s === "SHIPPED" && o.deliveryMode === "LOCAL" ? "Send out for delivery" : `Mark as ${ORDER_STATUS_LABEL[s].toLowerCase()}`}</button>
              </form>
            ))}
          </section>
          <section className="card grid gap-3 p-5">
            <h2 className="font-bold">Print & notify</h2>
            <div className="grid grid-cols-2 gap-2">
              <Link href={`/admin/print/order-sheet?ids=${o.id}`} target="_blank" className="btn-primary col-span-2">Full order sheet</Link>
              <Link href={`/admin/print/packing-slip?ids=${o.id}`} target="_blank" className="btn-ghost px-3">Packing slip</Link>
              <Link href={`/admin/print/label?ids=${o.id}`} target="_blank" className="btn-ghost px-3">Shipping label</Link>
              {isGift && <Link href={`/admin/print/gift-card?ids=${o.id}`} target="_blank" className="btn-ghost col-span-2">Gift message card</Link>}
              {printable && <Link href={`/invoice/${o.number}`} target="_blank" className="btn-ghost col-span-2">Open invoice</Link>}
            </div>
            {CUSTOMER_MESSAGE_STATUSES.includes(o.status) ? (
              <ActionForm action={resendOrderUpdate} submitLabel="Resend update to customer" pendingLabel="Sending…" buttonClass="btn-ghost w-full">
                <input type="hidden" name="id" value={o.id} />
                <p className="text-xs text-ink-faint">Sends the “{ORDER_STATUS_LABEL[o.status]}” WhatsApp message again to {o.shipPhone}.</p>
              </ActionForm>
            ) : (
              <p className="text-xs text-ink-faint">There is no customer message for this status.</p>
            )}
          </section>
          {(canRefund > 0 || refunds.length > 0) && (
            <section className="card grid gap-3 p-5 text-sm">
              <h2 className="font-bold">Refunds</h2>
              <p className="tnum text-ink-soft">Received {rupees(amountReceived(o), { decimals: true })} · refunded {rupees(o.refundedPaise, { decimals: true })}{o.refundRef ? ` · ref ${o.refundRef}` : ""}</p>
              {refunds.length > 0 && (
                <ol className="grid gap-1 text-xs">
                  {[...refunds].reverse().map((e) => (
                    <li key={e.id} className="tnum"><span className="text-ink-faint">{e.createdAt.toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}</span> · {e.note} <span className="text-ink-faint">by {e.actor}</span></li>
                  ))}
                </ol>
              )}
              {canRefund > 0 && roleCanRefund(me.role) && (
                <ActionForm action={recordRefund} submitLabel="Record refund" className="grid gap-2 border-t border-line pt-3" buttonClass="btn-ghost text-red-700">
                  <input type="hidden" name="id" value={o.id} />
                  <span className="label">Record a refund (up to {rupees(canRefund, { decimals: true })})</span>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="ref-amt" className="sr-only">Refund amount in rupees</label>
                      <input id="ref-amt" name="amount" type="number" step="0.01" min={0.01} max={(canRefund / 100).toFixed(2)} defaultValue={(canRefund / 100).toFixed(2)} className="input tnum" required />
                    </div>
                    <div>
                      <label htmlFor="ref-method" className="sr-only">Refund method</label>
                      <select id="ref-method" name="method" className="input" defaultValue={o.paymentMethod === "WALLET" ? "WALLET" : gwRefund ? "GATEWAY_AUTO" : "UPI"}>{REFUND_METHODS.filter((m) => !(o.paymentMethod === "WALLET" && m === "Payment gateway") && (m !== "GATEWAY_AUTO" || !!gwRefund)).map((m) => <option key={m} value={m}>{refundMethodLabel(m)}</option>)}</select>
                    </div>
                    <div className="col-span-2">
                      <label htmlFor="ref-ref" className="sr-only">Refund reference</label>
                      <input id="ref-ref" name="reference" className="input" placeholder="UTR / transaction reference (not needed for automatic)" maxLength={80} />
                    </div>
                    {gwRefund && <p className="col-span-2 text-xs text-ink-soft">“Automatic” sends up to {rupees(gwRefund.maxPaise, { decimals: true })} back to the customer’s card / UPI through {gwRefund.gateway === "TEST" ? "the test gateway" : gwRefund.gateway === "RAZORPAY" ? "Razorpay" : "Cashfree"} straight away; the gateway’s refund id is saved as the reference.</p>}
                  </div>
                  {o.walletPaise > 0 && <p className="text-xs text-leaf-700">{o.paymentMethod === "WALLET" ? "Paid from the store wallet: the refund goes back to the wallet at once (no reference needed)." : `${rupees(o.walletPaise, { decimals: true })} was paid from the store wallet: that part goes back to the wallet first, automatically; only the rest uses the method chosen here.`}</p>}
                  <input type="hidden" name="creditNoteShown" value="1" />
                  <label className="flex items-center gap-2 text-xs">
                    <input type="checkbox" name="creditNote" defaultChecked />
                    Issue a GST credit note for this refund (untick only for money that wasn’t for goods, e.g. a double payment)
                  </label>
                  {refundCanMove && (
                    <label className="flex items-center gap-2 text-xs">
                      <input type="checkbox" name="markRefunded" defaultChecked />
                      If this completes the refund, also move the order to “Refunded”
                    </label>
                  )}
                </ActionForm>
              )}
            </section>
          )}
          {creditNotes.length > 0 && (
            <section className="card grid gap-2 p-5 text-sm">
              <h2 className="font-bold">GST credit notes</h2>
              <ul className="grid gap-1">
                {creditNotes.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-2">
                    <Link href={`/invoice/credit-note/${c.id}`} target="_blank" className="font-mono text-leaf-700 underline">{c.number}</Link>
                    <span className="tnum text-ink-soft">{CN_REASON_LABEL[c.reason] ?? c.reason} · {rupees(c.totalPaise, { decimals: true })} · {c.createdAt.toLocaleDateString("en-IN")}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {o.business && (
            <section className="card grid gap-3 p-5 text-sm">
              <h2 className="font-bold">Business order</h2>
              <p><Link href={`/admin/b2b/${o.business.id}`} className="font-semibold text-leaf-700 underline">{o.business.businessName}</Link><br />
                <span className="font-mono text-xs">{o.business.gstin}</span></p>
              <dl className="tnum grid grid-cols-2 gap-1">
                <dt className="text-ink-soft">Payment</dt><dd>{B2B_PAYMENT_LABEL[o.paymentMethod] ?? o.paymentMethod}</dd>
                {o.poNumber && (<><dt className="text-ink-soft">Buyer PO</dt><dd>{o.poNumber}</dd></>)}
                {o.dueDate && (<><dt className="text-ink-soft">Due date</dt><dd className={o.dueDate < new Date() && o.amountPaidPaise < o.totalPaise ? "font-semibold text-red-700" : ""}>{o.dueDate.toLocaleDateString("en-IN")}</dd></>)}
                <dt className="text-ink-soft">Paid</dt><dd>{rupees(o.amountPaidPaise)} of {rupees(o.totalPaise)}</dd>
              </dl>
              {o.payments.map((p) => <p key={p.id} className="tnum text-xs text-ink-soft">{p.receivedAt.toLocaleDateString("en-IN")} · {rupees(p.amountPaise, { decimals: true })} · {p.method} · {p.reference}</p>)}
              {o.amountPaidPaise < o.totalPaise && !["CANCELLED", "REFUNDED"].includes(o.status) && (
                <form action={recordPayment} className="grid gap-2 border-t border-line pt-3">
                  <input type="hidden" name="orderId" value={o.id} />
                  <span className="label">Record payment received</span>
                  <div className="grid grid-cols-2 gap-2">
                    <input name="amount" type="number" step="0.01" min={1} defaultValue={(orderBalance({ ...o, creditNotes }) / 100).toFixed(2)} className="input tnum" aria-label="Amount ₹" required />
                    <select name="method" className="input" aria-label="Method"><option>NEFT</option><option>RTGS</option><option>UPI</option><option>CHEQUE</option></select>
                    <input name="reference" className="input" placeholder="UTR / cheque no." aria-label="Reference" required />
                    <input name="receivedAt" type="date" defaultValue={new Date().toISOString().slice(0, 10)} className="input" aria-label="Received on" required />
                  </div>
                  <button className="btn-primary">Record payment</button>
                </form>
              )}
              <form action={saveTaxDocs} className="grid gap-2 border-t border-line pt-3">
                <input type="hidden" name="id" value={o.id} />
                <span className="label">E-way bill & e-invoice {o.needsEwayBill && !o.ewayBillNo && <span className="pill ml-1 bg-grain-500 text-ink">E-way bill needed before shipping</span>}</span>
                <input name="ewayBillNo" defaultValue={o.ewayBillNo ?? ""} className="input font-mono" placeholder="E-way bill no. (12 digits)" aria-label="E-way bill number" inputMode="numeric" />
                <input name="irn" defaultValue={o.irn ?? ""} className="input font-mono text-xs" placeholder="IRN from e-invoice portal (optional)" aria-label="IRN" />
                <button className="btn-ghost">Save</button>
                {o.status !== "PENDING_PAYMENT" && o.status !== "CANCELLED" && (
                  <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    <a href={`/admin/orders/${o.id}/gst-file?kind=ewaybill`} className="text-leaf-700 underline">E-way bill file (JSON)</a>
                    {o.gstin && <a href={`/admin/orders/${o.id}/gst-file?kind=einvoice`} className="text-leaf-700 underline">E-invoice file (JSON)</a>}
                    <span className="text-ink-soft">Upload on ewaybillgst.gov.in / einvoice1.gst.gov.in, then save the numbers above.</span>
                  </p>
                )}
              </form>
            </section>
          )}
          <SplitMergeCard orderId={o.id} />
          <section className="card grid gap-1 p-5 text-sm">
            <h2 className="mb-1 font-bold">Ship to</h2>
            {o.addressChangedAt && <p className="text-xs font-semibold text-grain-700">Changed by the customer on {o.addressChangedAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</p>}
            <p>{o.shipName} · <span className="tnum">{o.shipPhone}</span></p>
            <p className="text-ink-soft">{o.shipLine1}{o.shipLine2 ? `, ${o.shipLine2}` : ""}<br />{o.shipCity}, {o.shipState} {o.shipPincode}</p>
            {o.gstin && <p>GSTIN <span className="font-mono">{o.gstin}</span></p>}
            {o.awb && <p className="mt-2">{o.courier} · AWB <span className="font-mono">{o.awb}</span></p>}
            {multiWarehouse && shipsFrom.length > 0 && (
              <p className="mt-2" title={[...new Set(shipsFrom.map((w) => `${w.code}: ${w.name}`))].join(", ")}>
                Ships from <span className="font-mono">{shipsFromLabel(shipsFrom)}</span>{new Set(shipsFrom.map((w) => w.code)).size > 1 && <span className="text-grain-700"> · split across warehouses</span>}
              </p>
            )}
            {ADDRESS_EDITABLE.includes(o.status) && (
              <details className="mt-2 border-t border-line pt-2">
                <summary className="cursor-pointer text-sm font-semibold text-leaf-700">Edit address & phone</summary>
                <ActionForm action={updateShippingAddress} submitLabel="Save shipping details" className="mt-3 grid gap-2">
                  <input type="hidden" name="id" value={o.id} />
                  <div><label htmlFor="sa-name" className="label">Name</label><input id="sa-name" name="name" defaultValue={o.shipName} className="input" required maxLength={80} /></div>
                  <div><label htmlFor="sa-phone" className="label">Mobile</label><input id="sa-phone" name="phone" defaultValue={o.shipPhone} className="input tnum" inputMode="tel" required /></div>
                  <div><label htmlFor="sa-l1" className="label">House / street</label><input id="sa-l1" name="line1" defaultValue={o.shipLine1} className="input" required maxLength={160} /></div>
                  <div><label htmlFor="sa-l2" className="label">Area / landmark (optional)</label><input id="sa-l2" name="line2" defaultValue={o.shipLine2 ?? ""} className="input" maxLength={160} /></div>
                  <div className="grid grid-cols-2 gap-2">
                    <div><label htmlFor="sa-city" className="label">City</label><input id="sa-city" name="city" defaultValue={o.shipCity} className="input" required /></div>
                    <div><label htmlFor="sa-pin" className="label">Pincode</label><input id="sa-pin" name="pincode" defaultValue={o.shipPincode} className="input tnum" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} required /></div>
                  </div>
                  <div><label htmlFor="sa-state" className="label">State</label>
                    <select id="sa-state" name="state" defaultValue={o.shipState} className="input">{INDIAN_STATES.map((st) => <option key={st}>{st}</option>)}</select></div>
                </ActionForm>
              </details>
            )}
          </section>
          <section className="card grid gap-1 p-5 text-sm">
            <h2 className="mb-1 font-bold">Customer</h2>
            <p>{o.user.name ?? "—"} · <span className="tnum">{o.user.phone}</span></p>
            {o.user.email && <p className="text-ink-soft">{o.user.email}</p>}
            {o.user.codDisabled && <p><span className="pill bg-red-100 text-red-800">COD turned off</span> <span className="text-xs text-ink-soft">{o.user.codDisabledReason}</span></p>}
          </section>
          {riskSettings && (
            <section className="card grid gap-2 p-5 text-sm" aria-labelledby="cod-risk-h">
              <h2 id="cod-risk-h" className="flex items-center gap-2 font-bold">COD risk <RiskBadge score={o.riskScore} advance={riskSettings.codRiskAdvanceScore} block={riskSettings.codRiskBlockScore} /></h2>
              {o.riskScore == null ? <p className="text-ink-soft">Not scored (placed before the COD risk check, or by staff).</p> : parseFlags(o.riskFlags).length === 0 ? <p className="text-ink-soft">No risk signals at checkout.</p> : (
                <ul className="list-disc pl-5 text-ink-soft">{parseFlags(o.riskFlags).map((f) => <li key={f}>{flagLabel(f)}</li>)}</ul>
              )}
              <Link href={`/admin/cod-risk?phone=${o.shipPhone}`} className="text-xs text-leaf-700 hover:underline">Check this customer now →</Link>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
