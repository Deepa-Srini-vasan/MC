import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { pageGuard } from "../../../guard";
import { ActionForm } from "../../../orders/ActionForm";
import { bookChosenCourier } from "../../../../shipmentActions";
import { courierOptionsForOrder, loadCourierOrder } from "@/lib/shipping/courier";
import { courierErrorMessage, type CourierOption } from "@/lib/shipping/courier/types";
import { COURIER_RULES, MIN_SHIPMENTS_FOR_RTO, STATS_DAYS, courierKey, isBlocked, isCourierRule, pickCourier, rtoPct } from "@/lib/shipping/courierChoice";
import { courierChoiceContext } from "@/lib/shipping/courierStats";

export const metadata = { title: "Compare couriers" };
export const dynamic = "force-dynamic";

/** Every courier that serves one packed order, with price, days, COD and our own record; book with any of them. */
export default async function ChooseCourier({ params }: { params: Promise<{ id: string }> }) {
  await pageGuard("orders");
  const { id } = await params;
  const order = await db.order.findUnique({ where: { id }, select: { id: true, number: true, status: true, deliveryMode: true, awb: true, needsEwayBill: true, ewayBillNo: true, shipCity: true, shipPincode: true, shipName: true, paymentMethod: true } });
  if (!order) notFound();
  const back = <Link href="/admin/shipments" className="text-sm text-ink-soft hover:underline">← Shipments</Link>;
  const stop = (msg: React.ReactNode) => <div className="grid max-w-4xl gap-4">{back}<h1 className="page-title">Compare couriers · {order.number}</h1><p className="card p-5 text-sm">{msg}</p></div>;
  if (order.deliveryMode !== "COURIER") return stop("This order goes with your own delivery team, not a courier.");
  if (order.awb) return stop(<>Already booked (AWB <b>{order.awb}</b>).</>);
  if (order.status !== "PACKED") return stop("Only packed orders can be booked. Pack it first.");
  if (order.needsEwayBill && !order.ewayBillNo) return stop(<>Add the e-way bill number on the <Link href={`/admin/orders/${order.id}`} className="underline">order page</Link> first.</>);

  const cod = order.paymentMethod === "COD";
  let options: CourierOption[] = [];
  let error: string | null = null;
  const loaded = await loadCourierOrder(order.id);
  try { options = await courierOptionsForOrder(order.id, loaded); } catch (e) { error = courierErrorMessage(e); }
  const ctx = await courierChoiceContext(cod);
  const choice = pickCourier(options, ctx);
  const rule = isCourierRule(ctx.rule) ? ctx.rule : 0;
  const sorted = [...options].sort((a, b) => a.ratePaise - b.ratePaise);
  const skippedWhy = new Map(choice.skipped.map((s) => [s.name, s.why]));

  return (
    <div className="grid max-w-4xl gap-5">
      <div>
        {back}
        <h1 className="page-title">Compare couriers · <Link href={`/admin/orders/${order.id}`} className="underline">{order.number}</Link></h1>
        <p className="text-sm text-ink-soft">
          To {order.shipName}, {order.shipCity} {order.shipPincode} · {(loaded.weightGrams / 1000).toFixed(2)} kg · {cod ? `COD ${rupees(loaded.codAmountPaise)}` : "Prepaid"}
        </p>
        <p className="mt-1 text-sm">
          Your rule: <b>{COURIER_RULES[rule].label}</b>{ctx.maxRtoPct > 0 ? `, skipping couriers above ${ctx.maxRtoPct}% RTO` : ""}{ctx.blocked.length ? `, never ${ctx.blocked.join(", ")}` : ""}.{" "}
          <Link href="/admin/settings#courierRule" className="underline">Change</Link>
        </p>
      </div>

      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">Couldn&apos;t get the courier list: {error}</p>}
      {!error && options.length === 0 && <p className="card p-5 text-sm">No courier serves this pincode for this parcel{cod ? " with cash on delivery" : ""}. Check the pincode, or ask the customer to pay online.</p>}

      {options.length > 0 && (
        <ActionForm action={bookChosenCourier} submitLabel="Book with the selected courier" pendingLabel="Booking…" className="grid gap-3">
          <input type="hidden" name="id" value={order.id} />
          <fieldset className="card overflow-x-auto">
            <legend className="sr-only">Couriers for this order</legend>
            <table className="w-full min-w-[720px] text-sm">
              <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
                <tr><th className="w-10 pl-4" /><th className="py-3">Courier</th><th className="text-right">Price</th><th className="text-right">Days</th><th className="px-3">COD</th><th className="text-right">Rating</th><th className="px-4">Our last {STATS_DAYS} days</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {sorted.map((o) => {
                  const s = ctx.stats.get(courierKey(o.name));
                  const r = rtoPct(s);
                  const auto = choice.option?.id === o.id;
                  const why = skippedWhy.get(o.name);
                  return (
                    <tr key={o.id} className={auto ? "bg-leaf-50" : why ? "text-ink-soft" : ""}>
                      <td className="pl-4"><input type="radio" name="courierId" value={o.id} defaultChecked={auto} aria-label={`Book with ${o.name}`} className="accent-leaf-700" /></td>
                      <td className="py-3">
                        <b>{o.name}</b>
                        {auto && <span className="pill ml-2 bg-leaf-700 text-white">Your rule picks this</span>}
                        {o.recommended && <span className="pill ml-2 bg-grain-100 text-grain-700">Courier&apos;s pick</span>}
                        {isBlocked(o.name, ctx.blocked) && <span className="pill ml-2 bg-red-50 text-red-800">Blocked</span>}
                        {why && !isBlocked(o.name, ctx.blocked) && <span className="block text-xs">Left out: {why}</span>}
                      </td>
                      <td className="tnum text-right">{rupees(o.ratePaise)}</td>
                      <td className="tnum text-right">{o.etaDays ?? "—"}</td>
                      <td className="px-3">{o.cod ? "Yes" : "No"}</td>
                      <td className="tnum text-right">{o.rating !== null ? o.rating.toFixed(1) : "—"}</td>
                      <td className="px-4 text-xs">
                        {s ? <>{s.shipped} shipped · {s.shipped ? Math.round((s.delivered / s.shipped) * 100) : 0}% delivered · <span className={r !== null && r > 10 && s.shipped >= MIN_SHIPMENTS_FOR_RTO ? "font-bold text-red-700" : ""}>{r !== null ? Math.round(r) : 0}% RTO</span>{s.avgDays !== null ? ` · ${s.avgDays} days avg` : ""}</> : <span className="text-ink-faint">No parcels yet</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </fieldset>
          <p className="text-xs text-ink-soft">
            {choice.option ? <>Your rule would book <b>{choice.option.name}</b> ({choice.reason}).</> : <>Your rule lets the courier company pick ({choice.reason}).</>} Prices are what the courier charges you, before GST, as quoted now.
          </p>
        </ActionForm>
      )}
    </div>
  );
}
