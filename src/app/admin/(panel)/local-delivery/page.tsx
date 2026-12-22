import Link from "next/link";
import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { rupees } from "@/lib/core/money";
import { pageGuard } from "../guard";
import { LdForm } from "../local-deliveries/LdForm";
import { addLocalPincodes, changeHoliday, changeLocalPincode, deleteSlot, saveLocalSettings, saveSlot } from "../../localDeliveryActions";
import { allSlotDays } from "@/lib/shipping/localBooking";
import { dayLabel, istParts, parseDays, timeRange, toClock } from "@/lib/shipping/localSlots";

export const metadata = { title: "Local delivery" };

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function SlotFields({ id, s }: { id: string; s?: { startMin: number; endMin: number; days: string; capacity: number; leadMinutes: number; active: boolean } }) {
  const days = parseDays(s?.days ?? "1,2,3,4,5,6");
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div><label htmlFor={`${id}-start`} className="label">Starts</label><input id={`${id}-start`} name="start" type="time" step={900} defaultValue={s ? toClock(s.startMin) : "16:00"} className="input tnum" required /></div>
        <div><label htmlFor={`${id}-end`} className="label">Ends</label><input id={`${id}-end`} name="end" type="time" step={900} defaultValue={s ? toClock(s.endMin) : "19:00"} className="input tnum" required /></div>
        <div><label htmlFor={`${id}-cap`} className="label">Max orders</label><input id={`${id}-cap`} name="capacity" type="number" min={1} max={500} defaultValue={s?.capacity ?? 20} className="input tnum" required /></div>
        <div><label htmlFor={`${id}-lead`} className="label">Closes (min before)</label><input id={`${id}-lead`} name="lead" type="number" min={0} max={1440} step={15} defaultValue={s?.leadMinutes ?? 60} className="input tnum" required /></div>
      </div>
      <fieldset className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
        <legend className="label">Runs on</legend>
        {DAYS.map((d, i) => (
          <label key={d} className="flex items-center gap-1"><input type="checkbox" name="days" value={i} defaultChecked={days.has(i)} className="accent-leaf-700" />{d}</label>
        ))}
      </fieldset>
      <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name="active" value="1" defaultChecked={s?.active ?? true} className="accent-leaf-700" /> Taking orders</label>
    </>
  );
}

export default async function LocalDeliverySettings() {
  await pageGuard("settings");
  const today = istParts(new Date()).ymd;
  const [settings, pins, slots, holidays] = await Promise.all([
    getSettings(),
    db.localPincode.findMany({ orderBy: { pincode: "asc" } }),
    db.deliverySlot.findMany({ orderBy: [{ startMin: "asc" }, { endMin: "asc" }] }),
    db.deliveryHoliday.findMany({ where: { date: { gte: today } }, orderBy: { date: "asc" } }),
  ]);
  const preview = await allSlotDays(new Date(), settings);
  const on = settings.localDeliveryOn === 1;

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="page-title">Local delivery</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-soft">
          Our own riders deliver to the pincodes below in time slots the customer picks at checkout. Everywhere else ships by courier as before.
          Riders are staff accounts with the <b>Delivery rider</b> role (<Link href="/admin/users" className="text-leaf-700 underline">Staff & roles</Link>); orders are sent out from{" "}
          <Link href="/admin/local-deliveries" className="text-leaf-700 underline">Orders → Local deliveries</Link>. All times are India time.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card grid content-start gap-3 p-5" aria-labelledby="ld-main">
          <h2 id="ld-main" className="flex items-center gap-2 font-bold">Switch & charges <span className={`pill ${on ? "bg-leaf-100 text-leaf-800" : "bg-grain-100 text-grain-700"}`}>{on ? "On" : "Off"}</span></h2>
          <LdForm action={saveLocalSettings} submitLabel="Save">
            <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name="on" value="1" defaultChecked={on} className="accent-leaf-700" /> Offer local delivery at checkout</label>
            <div className="grid grid-cols-3 gap-2">
              <div><label htmlFor="ld-fee" className="label">Delivery fee ₹</label><input id="ld-fee" name="fee" type="number" min={0} max={1000} step="0.01" defaultValue={(settings.localDeliveryFeePaise / 100).toFixed(2)} className="input tnum" /></div>
              <div><label htmlFor="ld-days" className="label">Days shown</label><input id="ld-days" name="days" type="number" min={1} max={14} defaultValue={settings.localSlotDays} className="input tnum" /></div>
              <div><label htmlFor="ld-att" className="label">Attempts</label><input id="ld-att" name="attempts" type="number" min={1} max={5} defaultValue={settings.localMaxAttempts} className="input tnum" /></div>
            </div>
            <p className="text-xs text-ink-faint">
              The fee replaces the courier charge ({rupees(settings.shippingFeePaise)}) and is free above the same free-shipping amount ({rupees(settings.freeShippingAbovePaise)}, lower for Gold, always free for Platinum). GST at the shipping rate, like courier charges.
              “Days shown” counts today. “Attempts”: failed doorstep visits before staff should return the order to stock (RTO) or cancel it. COD rules and the COD risk check are the same as for courier orders.
            </p>
          </LdForm>
        </section>

        <section className="card grid content-start gap-3 p-5" aria-labelledby="ld-area">
          <h2 id="ld-area" className="font-bold">Delivery area ({pins.filter((p) => p.active).length} pincode{pins.filter((p) => p.active).length === 1 ? "" : "s"})</h2>
          {pins.length === 0 && <p className="text-sm text-ink-soft">No pincodes yet. Add the ones around Tiruchengode your riders cover, e.g. 637211, 637214, 637209.</p>}
          {pins.length > 0 && (
            <ul className="grid gap-1 text-sm">
              {pins.map((p) => (
                <li key={p.pincode} className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-1.5 last:border-0">
                  <span><b className="tnum">{p.pincode}</b>{p.area ? <span className="text-ink-soft"> · {p.area}</span> : null} {!p.active && <span className="pill bg-grain-100 text-grain-700">Paused</span>}</span>
                  <span className="flex gap-1">
                    <LdForm action={changeLocalPincode} submitLabel={p.active ? "Pause" : "Resume"} buttonClass="btn-ghost px-2 py-1 text-xs" className="flex items-center gap-1">
                      <input type="hidden" name="pincode" value={p.pincode} /><input type="hidden" name="op" value="toggle" />
                    </LdForm>
                    <LdForm action={changeLocalPincode} submitLabel="Remove" buttonClass="btn-ghost px-2 py-1 text-xs text-red-700" className="flex items-center gap-1">
                      <input type="hidden" name="pincode" value={p.pincode} /><input type="hidden" name="op" value="remove" />
                    </LdForm>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <LdForm action={addLocalPincodes} submitLabel="Add pincodes" buttonClass="btn-ghost justify-self-start" className="grid gap-2 border-t border-line pt-3" resetOnOk>
            <div><label htmlFor="ld-pins" className="label">Pincodes (comma or space separated)</label><input id="ld-pins" name="pincodes" className="input tnum" inputMode="numeric" placeholder="637211, 637214" required /></div>
            <div><label htmlFor="ld-areaname" className="label">Area name (optional)</label><input id="ld-areaname" name="area" className="input" maxLength={60} placeholder="Tiruchengode" /></div>
          </LdForm>
        </section>
      </div>

      <section className="card grid gap-4 p-5" aria-labelledby="ld-slots">
        <div>
          <h2 id="ld-slots" className="font-bold">Time slots</h2>
          <p className="text-sm text-ink-soft">Each slot repeats on the ticked days. Booking for a slot closes the given minutes before it starts (e.g. a 9:00 slot with 60 minutes closes at 8:00 that morning). Full slots show greyed out at checkout.</p>
        </div>
        {slots.length === 0 && <p className="text-sm text-ink-soft">No slots yet. Add one below (for example 9:00–12:00, 12:00–15:00 and 16:00–19:00).</p>}
        <div className="grid gap-3 lg:grid-cols-2">
          {slots.map((s) => (
            <div key={s.id} className={`grid gap-2 rounded-xl border border-line p-3 ${s.active ? "" : "opacity-70"}`}>
              <p className="font-semibold">{timeRange(s.startMin, s.endMin)} {!s.active && <span className="pill bg-grain-100 text-grain-700">Off</span>}</p>
              <LdForm action={saveSlot} submitLabel="Save slot" buttonClass="btn-ghost justify-self-start">
                <input type="hidden" name="id" value={s.id} />
                <SlotFields id={`s-${s.id}`} s={s} />
              </LdForm>
              <LdForm action={deleteSlot} submitLabel="Delete slot" buttonClass="text-xs font-semibold text-red-700 underline justify-self-start" className="grid">
                <input type="hidden" name="id" value={s.id} />
              </LdForm>
            </div>
          ))}
        </div>
        <details className="rounded-xl border border-dashed border-line p-3">
          <summary className="cursor-pointer font-semibold text-leaf-700">Add a slot</summary>
          <LdForm action={saveSlot} submitLabel="Add slot" className="mt-3 grid gap-2" resetOnOk>
            <SlotFields id="new" />
          </LdForm>
        </details>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card grid content-start gap-3 p-5" aria-labelledby="ld-hol">
          <h2 id="ld-hol" className="font-bold">Holidays (no local deliveries)</h2>
          {holidays.length === 0 ? <p className="text-sm text-ink-soft">No upcoming holidays.</p> : (
            <ul className="grid gap-1 text-sm">
              {holidays.map((h) => (
                <li key={h.date} className="flex items-center justify-between gap-2">
                  <span><b>{dayLabel(h.date)}</b> <span className="tnum text-ink-faint">{h.date}</span>{h.note ? ` · ${h.note}` : ""}</span>
                  <LdForm action={changeHoliday} submitLabel="Remove" buttonClass="btn-ghost px-2 py-1 text-xs" className="flex items-center gap-1">
                    <input type="hidden" name="date" value={h.date} /><input type="hidden" name="op" value="remove" />
                  </LdForm>
                </li>
              ))}
            </ul>
          )}
          <LdForm action={changeHoliday} submitLabel="Add holiday" buttonClass="btn-ghost justify-self-start" className="grid gap-2 border-t border-line pt-3" resetOnOk>
            <div className="grid grid-cols-2 gap-2">
              <div><label htmlFor="ld-hdate" className="label">Date</label><input id="ld-hdate" name="date" type="date" min={today} className="input" required /></div>
              <div><label htmlFor="ld-hnote" className="label">Note (optional)</label><input id="ld-hnote" name="note" className="input" maxLength={80} placeholder="Pongal" /></div>
            </div>
          </LdForm>
        </section>

        <section className="card grid content-start gap-3 p-5" aria-labelledby="ld-prev">
          <h2 id="ld-prev" className="font-bold">What checkout offers right now</h2>
          {!on && <p className="text-sm text-grain-700">Local delivery is switched off, so checkout shows courier delivery only.</p>}
          {preview.length === 0 ? <p className="text-sm text-ink-soft">No open slots in the next {settings.localSlotDays} day{settings.localSlotDays === 1 ? "" : "s"}: local pincodes go by courier until a slot opens.</p> : (
            <ul className="grid gap-2 text-sm">
              {preview.map((d) => (
                <li key={d.date}>
                  <b>{dayLabel(d.date)}</b>
                  <span className="flex flex-wrap gap-1.5 pt-1">
                    {d.slots.map((s) => (
                      <span key={s.slotId} className={`pill tnum ${s.full ? "bg-line text-ink-faint line-through" : "bg-leaf-100 text-leaf-800"}`}>{timeRange(s.startMin, s.endMin)} · {s.booked}/{s.capacity}</span>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
