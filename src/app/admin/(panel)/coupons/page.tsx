import Link from "next/link";
import type { Coupon } from "@prisma/client";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { pageGuard } from "../guard";
import { ActionForm } from "../products/ActionForm";
import { createCouponWithDates, updateCoupon, toggleCouponActive, deleteCoupon } from "../../catalogActions";

export const metadata = { title: "Coupons" };

const TZ = "Asia/Kolkata";
/** YYYY-MM-DD in India time, for date inputs. */
const ymd = (d: Date | null) => (d ? d.toLocaleDateString("en-CA", { timeZone: TZ }) : "");
const nice = (d: Date) => d.toLocaleDateString("en-IN", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" });

function status(c: Coupon, now: Date) {
  if (!c.isActive) return { label: "Off", cls: "bg-line text-ink-soft" };
  if (c.usageLimit != null && c.usedCount >= c.usageLimit) return { label: "Used up", cls: "bg-grain-100 text-ink" };
  if (c.endsAt && c.endsAt < now) return { label: "Expired", cls: "bg-red-50 text-red-800" };
  if (c.startsAt && c.startsAt > now) return { label: "Scheduled", cls: "bg-sky-100 text-ink" };
  return { label: "Active", cls: "bg-leaf-100 text-leaf-800" };
}

const offer = (c: Pick<Coupon, "type" | "value" | "maxDiscountPaise">) =>
  `${c.type === "PERCENT" ? `${c.value}% off` : `${rupees(c.value)} off`}${c.maxDiscountPaise ? ` (max ${rupees(c.maxDiscountPaise)})` : ""}`;

export default async function Coupons() {
  await pageGuard("coupons");
  const now = new Date();
  const coupons = await db.coupon.findMany({ orderBy: { code: "asc" }, include: { affiliate: { select: { id: true, name: true } } } });
  const today = ymd(now);
  return (
    <div className="grid max-w-5xl gap-6">
      <div>
        <h1 className="page-title">Coupons</h1>
        <p className="text-sm text-ink-soft">Dates are in India time: a coupon starts at 00:00 on its start date and ends at 23:59 on its end date.</p>
      </div>

      <ul className="grid gap-3">
        {coupons.length === 0 && <li className="card p-5 text-sm text-ink-soft">No coupons yet.</li>}
        {coupons.map((c) => {
          const st = status(c, now);
          return (
            <li key={c.id} className="card grid gap-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="grid gap-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-base font-bold">{c.code}</span>
                    <span className={`pill ${st.cls}`}>{st.label}</span>
                    {c.affiliate && <Link href={`/admin/affiliates/${c.affiliate.id}`} className="pill bg-lilac-100 text-ink hover:underline">Affiliate: {c.affiliate.name}</Link>}
                  </p>
                  <p className="text-sm font-semibold">{offer(c)}{c.minOrderPaise > 0 && <span className="font-normal text-ink-soft"> on orders from {rupees(c.minOrderPaise)}</span>}</p>
                  <p className="text-xs text-ink-soft">{c.description}</p>
                  <p className="tnum text-xs text-ink-soft">
                    Used {c.usedCount}{c.usageLimit ? ` of ${c.usageLimit}` : " times"} ·{" "}
                    {c.startsAt ? `from ${nice(c.startsAt)}` : "no start date"} · {c.endsAt ? `until ${nice(c.endsAt)}` : "no end date"}
                  </p>
                </div>
                <div className="flex flex-wrap items-start gap-2">
                  <ActionForm action={toggleCouponActive} className="grid gap-1">
                    <input type="hidden" name="id" value={c.id} />
                    <button className="btn-ghost" aria-label={`${c.isActive ? "Turn off" : "Turn on"} coupon ${c.code}`}>{c.isActive ? "Turn off" : "Turn on"}</button>
                  </ActionForm>
                  <ActionForm
                    action={deleteCoupon}
                    confirm={c.usedCount > 0 ? `${c.code} has been used, so it can't be deleted. Turn it off instead?` : `Delete coupon ${c.code}? This can't be undone.`}
                    className="grid max-w-xs gap-1"
                  >
                    <input type="hidden" name="id" value={c.id} />
                    <button className="btn-ghost text-red-700 hover:border-red-400" aria-label={`Delete coupon ${c.code}`}>Delete</button>
                  </ActionForm>
                </div>
              </div>
              <details>
                <summary className="cursor-pointer text-sm font-semibold text-leaf-700">Edit offer and dates</summary>
                <ActionForm action={updateCoupon} className="mt-3 grid gap-3 sm:grid-cols-4">
                  <input type="hidden" name="id" value={c.id} />
                  <CouponFields id={c.id} c={c} />
                  <p className="text-xs text-ink-soft sm:col-span-4">The code and discount type can&apos;t be changed. To change them, create a new coupon and turn this one off.</p>
                  <div className="sm:col-span-4"><button className="btn-primary">Save coupon</button></div>
                </ActionForm>
              </details>
            </li>
          );
        })}
      </ul>

      <section className="card p-5">
        <h2 className="mb-3 font-bold">New coupon</h2>
        <ActionForm action={createCouponWithDates} reset className="grid gap-3 sm:grid-cols-4">
          <div><label className="label" htmlFor="cc">Code</label><input id="cc" name="code" className="input font-mono uppercase" required pattern="[A-Za-z0-9]{3,20}" maxLength={20} placeholder="RAGI10" /></div>
          <div>
            <label className="label" htmlFor="ct">Type</label>
            <select id="ct" name="type" className="input"><option value="PERCENT">Percent off</option><option value="FLAT">Flat ₹ off</option></select>
          </div>
          <CouponFields id="new" minDate={today} />
          <div className="sm:col-span-4"><button className="btn-primary">Create coupon</button></div>
        </ActionForm>
      </section>
    </div>
  );
}

function CouponFields({ id, c, minDate }: { id: string; c?: Coupon; minDate?: string }) {
  const flat = c?.type === "FLAT";
  return (
    <>
      <div>
        <label className="label" htmlFor={`v-${id}`}>{c ? (flat ? "Amount off ₹" : "Percent off") : "Value (% or ₹)"}</label>
        <input id={`v-${id}`} name="value" type="number" min={1} step={flat ? "0.01" : "1"} max={c && !flat ? 90 : undefined} defaultValue={c ? (flat ? c.value / 100 : c.value) : undefined} className="input tnum" required />
      </div>
      <div><label className="label" htmlFor={`m-${id}`}>Min order ₹</label><input id={`m-${id}`} name="minOrder" type="number" min={0} step="0.01" defaultValue={c ? c.minOrderPaise / 100 : 0} className="input tnum" /></div>
      <div className="sm:col-span-2"><label className="label" htmlFor={`d-${id}`}>Description shown to customers</label><input id={`d-${id}`} name="description" defaultValue={c?.description} maxLength={120} className="input" placeholder="10% off your first millet order" /></div>
      {(!c || !flat) && (
        <div><label className="label" htmlFor={`x-${id}`}>Max discount ₹ {c ? "" : "(% coupons)"}</label><input id={`x-${id}`} name="maxDiscount" type="number" min={1} step="0.01" defaultValue={c?.maxDiscountPaise ? c.maxDiscountPaise / 100 : ""} className="input tnum" placeholder="No cap" /></div>
      )}
      <div><label className="label" htmlFor={`u-${id}`}>Usage limit</label><input id={`u-${id}`} name="usageLimit" type="number" min={c ? Math.max(1, c.usedCount) : 1} defaultValue={c?.usageLimit ?? ""} className="input tnum" placeholder="Unlimited" /></div>
      <div><label className="label" htmlFor={`s-${id}`}>Starts on</label><input id={`s-${id}`} name="startsAt" type="date" defaultValue={c ? ymd(c.startsAt) : ""} className="input" /></div>
      <div><label className="label" htmlFor={`e-${id}`}>Ends on</label><input id={`e-${id}`} name="endsAt" type="date" min={minDate} defaultValue={c ? ymd(c.endsAt) : ""} className="input" /></div>
    </>
  );
}
