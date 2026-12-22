import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { ROLE_ACCESS } from "@/lib/auth/auth";
import { rupees } from "@/lib/core/money";
import { getSettings } from "@/lib/core/settings";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { pageGuard } from "../guard";
import { LdForm } from "./LdForm";
import { assignRiderAction, outForDeliveryAction, rescheduleAction, shareOutRidersAction } from "../../localDeliveryActions";
import { allSlotDays, codToCollect, orderSlotLabel, riders } from "@/lib/shipping/localDelivery";
import { addDays, dayLabel, isYmd, istParts, timeRange } from "@/lib/shipping/localSlots";

export const metadata = { title: "Local deliveries" };

const OPEN = ["PENDING_PAYMENT", "COD_CONFIRM", "CONFIRMED", "PACKED", "SHIPPED"];
const STATUS_PILL: Record<string, string> = {
  PACKED: "bg-leaf-100 text-leaf-800",
  SHIPPED: "bg-sky-100 text-ink",
  DELIVERED: "bg-leaf-700 text-white",
  CONFIRMED: "bg-grain-100 text-grain-700",
};

type Row = Awaited<ReturnType<typeof loadDay>>[number];
async function loadDay(date: string) {
  return db.order.findMany({
    where: { deliveryMode: "LOCAL", slotDate: date, status: { in: [...OPEN, "DELIVERED"] } },
    orderBy: [{ slotStartMin: "asc" }, { createdAt: "asc" }],
    include: { items: { select: { qty: true } } },
  });
}

export default async function LocalDeliveries({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const me = await pageGuard("delivery");
  // Riders only ever see their own list.
  if (!ROLE_ACCESS[me.role]?.includes("orders")) redirect("/admin/local-deliveries/rider");
  const sp = await searchParams;
  const today = istParts(new Date()).ymd;
  const date = sp.date && isYmd(sp.date) ? sp.date : today;
  const settings = await getSettings();
  const [orders, riderList, attention, slotChoices] = await Promise.all([
    loadDay(date),
    riders(),
    // Missed deliveries waiting for a new slot, and open orders whose slot has passed.
    db.order.findMany({
      where: { deliveryMode: "LOCAL", status: { in: OPEN }, OR: [{ needsReschedule: true }, { slotDate: { lt: today } }] },
      orderBy: { slotDate: "asc" },
      take: 50,
    }),
    allSlotDays(new Date(), { ...settings, localSlotDays: 7 }),
  ]);
  const riderName = new Map(riderList.map((r) => [r.id, r.name || r.phone]));
  const groups = new Map<string, Row[]>();
  for (const o of orders) {
    const k = `${o.slotStartMin}-${o.slotEndMin}`;
    groups.set(k, [...(groups.get(k) ?? []), o]);
  }
  const packedReady = orders.filter((o) => o.status === "PACKED");
  const unassigned = orders.filter((o) => !o.riderId && (o.status === "CONFIRMED" || o.status === "PACKED")).length;
  const ridersToday = [...new Set(orders.map((o) => o.riderId).filter((x): x is string => !!x))];
  const slotOptions = slotChoices.flatMap((d) => d.slots.filter((s) => !s.full).map((s) => ({ value: `${d.date}|${s.slotId}`, label: `${dayLabel(d.date)}, ${timeRange(s.startMin, s.endMin)} (${s.booked}/${s.capacity})` })));

  const RescheduleForm = ({ id }: { id: string }) => (
    <LdForm action={rescheduleAction} submitLabel="Move" buttonClass="btn-ghost px-3 py-1.5" className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="orderId" value={id} />
      <label htmlFor={`rs-${id}`} className="sr-only">New slot</label>
      <select id={`rs-${id}`} name="slot" className="input max-w-[16rem] py-1.5" defaultValue="" required>
        <option value="" disabled>New slot…</option>
        {slotOptions.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
      </select>
    </LdForm>
  );

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Local deliveries</h1>
          <p className="text-sm text-ink-soft">Orders our own riders deliver, by slot. Assign a rider, print the run sheet, then send packed orders out: the customer gets a 4-digit code on WhatsApp to give the rider.</p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <Link href="/admin/local-deliveries/rider" className="btn-ghost px-3 py-1.5">Rider screen</Link>
          <Link href="/admin/local-deliveries/cash" className="btn-ghost px-3 py-1.5">Rider cash</Link>
          <Link href="/admin/local-delivery" className="btn-ghost px-3 py-1.5">Slots & area</Link>
        </div>
      </div>

      {settings.localDeliveryOn !== 1 && <p className="rounded-lg bg-grain-50 px-3 py-2 text-sm text-grain-700">Local delivery is switched off for new orders (Store → Local delivery). Orders already booked still show here.</p>}
      {riderList.length === 0 && <p className="rounded-lg bg-grain-50 px-3 py-2 text-sm text-grain-700">No delivery riders yet. Add a staff account with the <b>Delivery rider</b> role on <Link href="/admin/users" className="underline">Staff & roles</Link>.</p>}

      {attention.length > 0 && (
        <section className="card grid gap-3 border-grain-300 p-5" aria-labelledby="ld-att">
          <h2 id="ld-att" className="font-bold">Needs a new slot ({attention.length})</h2>
          <ul className="grid gap-3 text-sm">
            {attention.map((o) => (
              <li key={o.id} className="grid gap-2 border-b border-line pb-3 last:border-0 sm:grid-cols-[1fr_auto] sm:items-center">
                <span>
                  <Link href={`/admin/orders/${o.id}`} className="font-semibold text-leaf-700 underline">{o.number}</Link> · {o.shipName} · {o.shipPincode}
                  <span className="block text-xs text-ink-soft">
                    Was {orderSlotLabel(o) ?? "—"} · {ORDER_STATUS_LABEL[o.status]}
                    {o.deliveryAttempts > 0 && <> · <b className={o.deliveryAttempts >= settings.localMaxAttempts ? "text-red-700" : ""}>{o.deliveryAttempts} failed attempt{o.deliveryAttempts === 1 ? "" : "s"}</b></>}
                    {o.deliveryAttempts >= settings.localMaxAttempts && <> · limit reached: mark it returned (RTO) or cancel it on the order page</>}
                  </span>
                </span>
                <RescheduleForm id={o.id} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/admin/local-deliveries?date=${addDays(date, -1)}`} className="btn-ghost px-3 py-1.5" aria-label="Previous day">←</Link>
          <h2 className="text-lg font-bold">{dayLabel(date)}{date === today ? " (today)" : ""}</h2>
          <Link href={`/admin/local-deliveries?date=${addDays(date, 1)}`} className="btn-ghost px-3 py-1.5" aria-label="Next day">→</Link>
          <form method="get" className="flex items-center gap-1">
            <label htmlFor="ld-date" className="sr-only">Date</label>
            <input id="ld-date" type="date" name="date" defaultValue={date} className="input py-1.5" />
            <button className="btn-ghost px-3 py-1.5">Go</button>
          </form>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <Link href={`/admin/print/run-sheet?date=${date}`} target="_blank" className="btn-ghost px-3 py-1.5">Run sheet (all)</Link>
          {ridersToday.map((r) => <Link key={r} href={`/admin/print/run-sheet?date=${date}&rider=${r}`} target="_blank" className="btn-ghost px-3 py-1.5">Run sheet · {riderName.get(r) ?? "rider"}</Link>)}
        </div>
        {riderList.length > 0 && unassigned > 0 && (
          <LdForm action={shareOutRidersAction} submitLabel={`Share out ${unassigned} unassigned`} pendingLabel="Assigning…" buttonClass="btn-primary px-3 py-1.5 text-sm" className="flex w-full flex-wrap items-center gap-2" ariaLabel="Share out unassigned deliveries">
            <input type="hidden" name="date" value={date} />
            <span className="text-xs text-ink-soft">Gives each rider an even share; orders to the same pincode go to the same rider.</span>
          </LdForm>
        )}
      </section>

      {orders.length === 0 && <p className="card p-6 text-center text-sm text-ink-soft">No local deliveries booked for this day.</p>}
      {packedReady.length > 0 && packedReady.some((o) => !o.riderId) && <p className="text-sm text-grain-700">Packed orders need a rider before they can go out.</p>}

      {[...groups.entries()].map(([k, list]) => {
        const [s, e] = k.split("-").map(Number);
        const cod = list.reduce((sum, o) => sum + (o.status === "DELIVERED" ? 0 : codToCollect(o)), 0);
        return (
          <section key={k} className="card overflow-x-auto" aria-label={`Slot ${timeRange(s, e)}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-3">
              <h3 className="font-bold">{timeRange(s, e)} <span className="text-sm font-normal text-ink-soft">· {list.length} order{list.length === 1 ? "" : "s"}</span></h3>
              {cod > 0 && <span className="tnum text-sm text-ink-soft">COD to collect {rupees(cod, { decimals: true })}</span>}
            </div>
            <table className="w-full min-w-[820px] text-sm">
              <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
                <tr><th className="px-4 py-2">Order</th><th>Deliver to</th><th>Items</th><th>Collect</th><th>Status</th><th>Rider</th><th className="px-4">Send</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {list.map((o) => {
                  const due = codToCollect(o);
                  const canAssign = OPEN.includes(o.status);
                  return (
                    <tr key={o.id} className="align-top">
                      <td className="px-4 py-3"><Link href={`/admin/orders/${o.id}`} className="font-semibold text-leaf-700 underline">{o.number}</Link>
                        {o.deliveryAttempts > 0 && <span className="block text-xs text-red-700">{o.deliveryAttempts} failed attempt{o.deliveryAttempts === 1 ? "" : "s"}</span>}</td>
                      <td className="py-3">{o.shipName}<span className="block text-xs text-ink-faint">{o.shipLine1}{o.shipLine2 ? `, ${o.shipLine2}` : ""}, {o.shipCity} {o.shipPincode}</span></td>
                      <td className="tnum py-3">{o.items.reduce((n, i) => n + i.qty, 0)}</td>
                      <td className="tnum py-3">{o.status === "DELIVERED" ? <span className="text-ink-faint">—</span> : due > 0 ? <span className="pill bg-grain-50 text-grain-700">COD {rupees(due, { decimals: true })}</span> : <span className="text-ink-soft">Prepaid</span>}</td>
                      <td className="py-3"><span className={`pill ${STATUS_PILL[o.status] ?? "bg-line text-ink"}`}>{o.status === "SHIPPED" ? "Out for delivery" : ORDER_STATUS_LABEL[o.status]}</span></td>
                      <td className="py-2">
                        {canAssign ? (
                          <LdForm action={assignRiderAction} submitLabel="Set" buttonClass="btn-ghost px-2 py-1 text-xs" className="flex flex-wrap items-center gap-1">
                            <input type="hidden" name="orderId" value={o.id} />
                            <label htmlFor={`r-${o.id}`} className="sr-only">Rider for {o.number}</label>
                            <select id={`r-${o.id}`} name="riderId" defaultValue={o.riderId ?? ""} className="input max-w-[10rem] py-1 text-sm">
                              <option value="">No rider</option>
                              {riderList.map((r) => <option key={r.id} value={r.id}>{r.name || r.phone}</option>)}
                            </select>
                          </LdForm>
                        ) : <span>{o.riderId ? riderName.get(o.riderId) ?? "—" : "—"}</span>}
                      </td>
                      <td className="px-4 py-2">
                        {o.status === "PACKED" ? (
                          <LdForm action={outForDeliveryAction} submitLabel="Out for delivery" pendingLabel="Sending…" buttonClass="btn-primary px-3 py-1.5 text-sm" className="grid gap-1">
                            <input type="hidden" name="orderId" value={o.id} />
                          </LdForm>
                        ) : o.status === "SHIPPED" ? <span className="text-xs text-ink-soft">With rider since {o.outForDeliveryAt?.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) ?? "—"}</span>
                          : o.status === "DELIVERED" ? <span className="text-xs text-ink-soft">{o.deliveredAt?.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}</span>
                          : <Link href="/admin/pack" className="text-xs text-leaf-700 underline">Pack first</Link>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        );
      })}
    </div>
  );
}
