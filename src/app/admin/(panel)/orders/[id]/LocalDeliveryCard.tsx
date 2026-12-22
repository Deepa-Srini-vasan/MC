import Link from "next/link";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { getSettings } from "@/lib/core/settings";
import { LdForm } from "../../local-deliveries/LdForm";
import { assignRiderAction, resendCodeAction, rescheduleAction } from "../../../localDeliveryActions";
import { allSlotDays, codToCollect, orderSlotLabel, riders } from "@/lib/shipping/localDelivery";
import { dayLabel, FAIL_REASON_LABEL, OTP_MAX_TRIES, timeRange } from "@/lib/shipping/localSlots";

const OPEN = ["PENDING_PAYMENT", "COD_CONFIRM", "CONFIRMED", "PACKED", "SHIPPED"];
const METHOD: Record<string, string> = { OTP: "Customer’s code", PHOTO: "Photo proof", STAFF: "Marked by staff" };

/** Slot, rider, delivery code status, proof of delivery and failed attempts for a LOCAL order. */
export async function LocalDeliveryCard({ orderId }: { orderId: string }) {
  const o = await db.order.findUnique({ where: { id: orderId }, include: { deliveryLogs: { orderBy: { createdAt: "desc" } } } });
  if (!o || o.deliveryMode !== "LOCAL") return null;
  const [riderList, settings] = await Promise.all([riders(), getSettings()]);
  const people = await db.user.findMany({ where: { id: { in: [...new Set([o.riderId, ...o.deliveryLogs.map((l) => l.riderId)].filter((x): x is string => !!x))] } }, select: { id: true, name: true, phone: true } });
  const nameOf = (id: string | null) => { const p = people.find((u) => u.id === id); return p ? p.name || p.phone : "—"; };
  const open = OPEN.includes(o.status);
  const slots = open ? (await allSlotDays(new Date(), { ...settings, localSlotDays: 7 })).flatMap((d) => d.slots.filter((s) => !s.full).map((s) => ({ value: `${d.date}|${s.slotId}`, label: `${dayLabel(d.date)}, ${timeRange(s.startMin, s.endMin)} (${s.booked}/${s.capacity})` }))) : [];
  const due = codToCollect(o);

  return (
    <section className="card grid gap-3 p-5 text-sm" aria-labelledby="ld-h">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 id="ld-h" className="font-bold">Local delivery (own riders)</h2>
        <Link href={o.slotDate ? `/admin/local-deliveries?date=${o.slotDate}` : "/admin/local-deliveries"} className="text-xs text-leaf-700 underline">Local deliveries</Link>
      </div>
      <dl className="tnum grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="text-ink-soft">Slot</dt><dd className="font-semibold">{orderSlotLabel(o) ?? "—"}{o.needsReschedule && <span className="pill ml-2 bg-red-100 text-red-800">Needs a new slot</span>}</dd>
        <dt className="text-ink-soft">Rider</dt><dd>{o.riderId ? nameOf(o.riderId) : "Not assigned"}</dd>
        {due > 0 && open && (<><dt className="text-ink-soft">To collect</dt><dd>{rupees(due, { decimals: true })} (COD)</dd></>)}
        {o.outForDeliveryAt && (<><dt className="text-ink-soft">Out for delivery</dt><dd>{o.outForDeliveryAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })}</dd></>)}
        {o.status === "SHIPPED" && (<><dt className="text-ink-soft">Delivery code</dt><dd>{o.deliveryOtp ? `Sent to customer · ${o.deliveryOtpTries}/${OTP_MAX_TRIES} wrong tries` : "—"}</dd></>)}
        {o.deliveryAttempts > 0 && (<><dt className="text-ink-soft">Failed attempts</dt><dd className={o.deliveryAttempts >= settings.localMaxAttempts ? "font-semibold text-red-700" : ""}>{o.deliveryAttempts}{o.deliveryAttempts >= settings.localMaxAttempts ? " · limit reached: mark returned (RTO) or cancel" : ""}</dd></>)}
      </dl>

      {o.deliveryLogs.length > 0 && (
        <ol className="grid gap-2 border-t border-line pt-3">
          {o.deliveryLogs.map((l) => (
            <li key={l.id} className="grid gap-0.5">
              <span>
                <b className={l.outcome === "DELIVERED" ? "text-leaf-700" : "text-red-700"}>{l.outcome === "DELIVERED" ? `Delivered · ${METHOD[l.method ?? ""] ?? l.method}` : `Failed · ${FAIL_REASON_LABEL[l.reason ?? ""] ?? l.reason}`}</b>
                <span className="text-xs text-ink-faint"> · {l.createdAt.toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Kolkata" })} · {nameOf(l.riderId)}</span>
              </span>
              {l.collectedPaise > 0 && <span className="tnum text-xs">{rupees(l.collectedPaise, { decimals: true })} collected by {l.collectedVia === "UPI" ? "UPI" : "cash"}{l.handedOverAt ? ` · handed over ${l.handedOverAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}` : " · not handed over yet"}</span>}
              {l.outcome === "DELIVERED" && l.reason && <span className="text-xs text-ink-soft">No code because: {l.reason}</span>}
              {l.note && <span className="text-xs text-ink-soft">“{l.note}”</span>}
              {l.photoFile && (
                <a href={`/api/admin/delivery-photo/${l.photoFile}`} target="_blank" rel="noopener noreferrer" className="justify-self-start">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/admin/delivery-photo/${l.photoFile}`} alt={`Proof of delivery photo for ${o.number}`} className="mt-1 h-28 w-28 rounded-lg border border-line object-cover" />
                </a>
              )}
            </li>
          ))}
        </ol>
      )}

      {open && (
        <div className="grid gap-3 border-t border-line pt-3">
          {o.status !== "SHIPPED" && (
            <LdForm action={assignRiderAction} submitLabel="Save rider" buttonClass="btn-ghost px-3 py-1.5" className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="orderId" value={o.id} />
              <label htmlFor="ld-rider" className="sr-only">Rider</label>
              <select id="ld-rider" name="riderId" defaultValue={o.riderId ?? ""} className="input max-w-[12rem] py-1.5">
                <option value="">No rider</option>
                {riderList.map((r) => <option key={r.id} value={r.id}>{r.name || r.phone}</option>)}
              </select>
            </LdForm>
          )}
          <LdForm action={rescheduleAction} submitLabel="Change slot" buttonClass="btn-ghost px-3 py-1.5" className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="orderId" value={o.id} />
            <label htmlFor="ld-slot" className="sr-only">New slot</label>
            <select id="ld-slot" name="slot" defaultValue="" className="input max-w-[16rem] py-1.5" required>
              <option value="" disabled>New slot…</option>
              {slots.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </LdForm>
          {o.status === "SHIPPED" && o.deliveryOtp && (
            <LdForm action={resendCodeAction} submitLabel="Resend delivery code to customer" pendingLabel="Sending…" buttonClass="btn-ghost px-3 py-1.5 justify-self-start">
              <input type="hidden" name="orderId" value={o.id} />
            </LdForm>
          )}
        </div>
      )}
    </section>
  );
}
