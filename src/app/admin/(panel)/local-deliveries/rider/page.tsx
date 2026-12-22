import Link from "next/link";
import { db } from "@/lib/core/db";
import { ROLE_ACCESS } from "@/lib/auth/auth";
import { rupees } from "@/lib/core/money";
import { pageGuard } from "../../guard";
import { LdForm } from "../LdForm";
import { deliverWithCodeAction, deliverWithPhotoAction, failedAttemptAction } from "../../../localDeliveryActions";
import { codToCollect, mapsLink, orderSlotLabel } from "@/lib/shipping/localDelivery";
import { FAIL_REASONS, FAIL_REASON_LABEL, istParts, istInstant } from "@/lib/shipping/localSlots";

export const metadata = { title: "My deliveries" };
export const dynamic = "force-dynamic";

function CollectChoice({ id, due }: { id: string; due: number }) {
  if (due <= 0) return <p className="text-sm font-semibold text-leaf-700">Prepaid: nothing to collect.</p>;
  return (
    <fieldset className="grid gap-1 rounded-lg bg-grain-50 p-3">
      <legend className="sr-only">Payment collected</legend>
      <p className="text-sm font-bold text-grain-700">Collect {rupees(due, { decimals: true })}</p>
      <label className="flex items-center gap-2 text-sm"><input type="radio" name="collected" value="CASH" required className="h-5 w-5 accent-leaf-700" id={`${id}-cash`} /> Cash collected {rupees(due, { decimals: true })}</label>
      <label className="flex items-center gap-2 text-sm"><input type="radio" name="collected" value="UPI" className="h-5 w-5 accent-leaf-700" id={`${id}-upi`} /> UPI collected {rupees(due, { decimals: true })}</label>
    </fieldset>
  );
}

export default async function RiderScreen() {
  const me = await pageGuard("delivery");
  const isOffice = ROLE_ACCESS[me.role]?.includes("orders");
  const today = istParts(new Date()).ymd;
  const startOfToday = istInstant(today, 0);
  const [out, coming, done] = await Promise.all([
    db.order.findMany({ where: { deliveryMode: "LOCAL", riderId: me.id, status: "SHIPPED" }, orderBy: [{ slotDate: "asc" }, { slotStartMin: "asc" }], include: { items: { select: { qty: true } } } }),
    db.order.findMany({ where: { deliveryMode: "LOCAL", riderId: me.id, status: { in: ["CONFIRMED", "PACKED"] }, slotDate: today }, orderBy: { slotStartMin: "asc" }, select: { id: true, number: true, shipName: true, shipPincode: true, status: true, slotDate: true, slotStartMin: true, slotEndMin: true, deliveryMode: true } }),
    db.deliveryAttempt.findMany({ where: { riderId: me.id, createdAt: { gte: startOfToday } }, orderBy: { createdAt: "desc" }, include: { order: { select: { number: true, shipName: true } } } }),
  ]);
  const cash = done.filter((d) => d.outcome === "DELIVERED" && d.collectedVia === "CASH").reduce((s, d) => s + d.collectedPaise, 0);
  const upi = done.filter((d) => d.outcome === "DELIVERED" && d.collectedVia === "UPI").reduce((s, d) => s + d.collectedPaise, 0);

  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="page-title">My deliveries today</h1>
          <p className="text-sm text-ink-soft">{out.length} out with you{coming.length ? ` · ${coming.length} still at the store` : ""}</p>
        </div>
        {isOffice && <Link href="/admin/local-deliveries" className="text-sm text-leaf-700 underline">← All local deliveries</Link>}
      </div>

      {(cash > 0 || upi > 0) && (
        <p className="card tnum p-3 text-sm">Collected today: <b>cash {rupees(cash, { decimals: true })}</b> · UPI {rupees(upi, { decimals: true })}. Hand the cash to the office at the end of the day.</p>
      )}

      {out.length === 0 && <p className="card p-6 text-center text-sm text-ink-soft">Nothing out for delivery with you right now.</p>}

      {out.map((o) => {
        const due = codToCollect(o);
        const units = o.items.reduce((n, i) => n + i.qty, 0);
        return (
          <article key={o.id} className="card grid gap-3 p-4" aria-labelledby={`h-${o.id}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 id={`h-${o.id}`} className="text-lg font-bold">{o.shipName}</h2>
                <p className="text-xs text-ink-soft"><span className="tnum">{o.number}</span> · {orderSlotLabel(o) ?? "—"} · {units} item{units === 1 ? "" : "s"}</p>
              </div>
              {due > 0 ? <span className="pill tnum bg-grain-100 text-grain-700">COD {rupees(due, { decimals: true })}</span> : <span className="pill bg-leaf-100 text-leaf-800">Prepaid</span>}
            </div>
            <p className="break-words text-sm">{o.shipLine1}{o.shipLine2 ? `, ${o.shipLine2}` : ""}, {o.shipCity} {o.shipPincode}</p>
            {o.deliveryAttempts > 0 && <p className="text-xs font-semibold text-red-700">{o.deliveryAttempts} earlier attempt{o.deliveryAttempts === 1 ? "" : "s"} failed</p>}
            <div className="grid grid-cols-2 gap-2">
              <a href={`tel:+91${o.shipPhone}`} className="btn-ghost justify-center py-3 text-center">📞 Call</a>
              <a href={mapsLink(o)} target="_blank" rel="noopener noreferrer" className="btn-ghost justify-center py-3 text-center">🗺️ Map</a>
            </div>

            <LdForm action={deliverWithCodeAction} submitLabel="Delivered" pendingLabel="Checking…" buttonClass="btn-primary w-full py-3 text-base" className="grid gap-2 border-t border-line pt-3">
              <input type="hidden" name="orderId" value={o.id} />
              <label htmlFor={`code-${o.id}`} className="label">Customer’s 4-digit code</label>
              <input id={`code-${o.id}`} name="code" className="input tnum text-center text-2xl tracking-[0.5em]" inputMode="numeric" autoComplete="off" pattern="[0-9]{4}" maxLength={4} required />
              <CollectChoice id={`c-${o.id}`} due={due} />
            </LdForm>

            <details className="rounded-lg border border-line p-3">
              <summary className="cursor-pointer text-sm font-semibold">Customer can’t give the code? Photo proof</summary>
              <LdForm action={deliverWithPhotoAction} submitLabel="Delivered with photo" pendingLabel="Uploading…" buttonClass="btn-primary w-full py-3" className="mt-3 grid gap-2">
                <input type="hidden" name="orderId" value={o.id} />
                <label htmlFor={`ph-${o.id}`} className="label">Photo of the parcel at the door</label>
                <input id={`ph-${o.id}`} name="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="input" required />
                <label htmlFor={`why-${o.id}`} className="label">Why no code?</label>
                <input id={`why-${o.id}`} name="reason" className="input" maxLength={200} placeholder="Handed to security / neighbour; customer’s phone off" required minLength={3} />
                <CollectChoice id={`p-${o.id}`} due={due} />
              </LdForm>
            </details>

            <details className="rounded-lg border border-line p-3">
              <summary className="cursor-pointer text-sm font-semibold text-red-700">Couldn’t deliver</summary>
              <LdForm action={failedAttemptAction} submitLabel="Record failed attempt" buttonClass="btn-ghost w-full py-3 text-red-700" className="mt-3 grid gap-2">
                <input type="hidden" name="orderId" value={o.id} />
                <fieldset className="grid gap-1">
                  <legend className="label">What happened?</legend>
                  {FAIL_REASONS.map((r) => (
                    <label key={r} className="flex items-center gap-2 text-sm"><input type="radio" name="reason" value={r} required className="h-5 w-5 accent-leaf-700" /> {FAIL_REASON_LABEL[r]}</label>
                  ))}
                </fieldset>
                <label htmlFor={`n-${o.id}`} className="label">Note (optional)</label>
                <input id={`n-${o.id}`} name="note" className="input" maxLength={300} placeholder="Called twice, no answer" />
              </LdForm>
            </details>
          </article>
        );
      })}

      {coming.length > 0 && (
        <section className="card grid gap-2 p-4 text-sm" aria-labelledby="coming-h">
          <h2 id="coming-h" className="font-bold">Still at the store (today)</h2>
          <ul className="grid gap-1">{coming.map((o) => <li key={o.id}><span className="tnum">{o.number}</span> · {o.shipName} · {orderSlotLabel(o)} · {o.status === "PACKED" ? "packed" : "being packed"}</li>)}</ul>
        </section>
      )}

      {done.length > 0 && (
        <section className="card grid gap-2 p-4 text-sm" aria-labelledby="done-h">
          <h2 id="done-h" className="font-bold">Done today</h2>
          <ul className="grid gap-1">
            {done.map((d) => (
              <li key={d.id} className="flex flex-wrap justify-between gap-2">
                <span><span className="tnum">{d.order.number}</span> · {d.order.shipName}</span>
                <span className={d.outcome === "DELIVERED" ? "text-leaf-700" : "text-red-700"}>
                  {d.outcome === "DELIVERED" ? `Delivered${d.collectedPaise ? ` · ${d.collectedVia === "UPI" ? "UPI" : "cash"} ${rupees(d.collectedPaise, { decimals: true })}` : ""}` : FAIL_REASON_LABEL[d.reason ?? ""] ?? "Failed"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
