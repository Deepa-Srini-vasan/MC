import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { pageGuard } from "../../guard";
import { ActionForm } from "../../products/ActionForm";
import { OfferForm, type OfferFormValues } from "../OfferForm";
import { offerFormOptions, offerStats, offerStatus, ymd } from "../data";
import { toggleOffer, duplicateOffer, deleteOffer } from "../../../offerActions";
import type { OfferType } from "@/lib/marketing/offerText";

export const metadata = { title: "Edit offer" };

export default async function EditOffer({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string; copied?: string }> }) {
  await pageGuard("coupons");
  const { id } = await params;
  const sp = await searchParams;
  const o = await db.offer.findUnique({ where: { id } });
  if (!o) notFound();
  const [options, stats, recent] = await Promise.all([
    offerFormOptions(),
    offerStats(),
    db.order.findMany({ where: { offersApplied: { contains: `"id":"${o.id}"` } }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, number: true, status: true, totalPaise: true, createdAt: true } }),
  ]);
  const s = stats.get(o.id);
  const st = offerStatus(o, new Date());
  const initial: OfferFormValues = {
    id: o.id, name: o.name, label: o.label, type: o.type as OfferType, value: o.value, maxDiscountPaise: o.maxDiscountPaise, minCartPaise: o.minCartPaise,
    appliesTo: o.appliesTo, targetIds: o.targetIds.split(",").filter(Boolean), buyQty: o.buyQty, getQty: o.getQty, giftVariantId: o.giftVariantId,
    stackWithCoupon: o.stackWithCoupon, firstOrderOnly: o.firstOrderOnly, tiers: o.tiers.split(",").filter(Boolean), priority: o.priority,
    usageLimit: o.usageLimit, usedCount: o.usedCount, startsAt: ymd(o.startsAt), endsAt: ymd(o.endsAt), isActive: o.isActive, showCountdown: o.showCountdown,
  };
  return (
    <div className="grid max-w-4xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/admin/offers" className="text-sm text-leaf-700 underline">← All offers</Link>
          <h1 className="flex flex-wrap items-center gap-2 page-title">{o.name} <span className={`pill text-sm ${st.cls}`}>{st.label}</span></h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <ActionForm action={toggleOffer}><input type="hidden" name="id" value={o.id} /><button className="btn-ghost">{o.isActive ? "Turn off" : "Turn on"}</button></ActionForm>
          <ActionForm action={duplicateOffer}><input type="hidden" name="id" value={o.id} /><button className="btn-ghost">Duplicate</button></ActionForm>
          <ActionForm action={deleteOffer} confirm={o.usedCount > 0 ? `${o.name} has been used, so it can't be deleted. Turn it off instead?` : `Delete offer ${o.name}? This can't be undone.`} className="max-w-xs">
            <input type="hidden" name="id" value={o.id} /><button className="btn-ghost text-red-700 hover:border-red-400">Delete</button>
          </ActionForm>
        </div>
      </div>
      {sp.created && <p role="status" className="text-sm text-leaf-700">Offer created{o.isActive ? "" : " (switched off: turn it on when you're ready)"}.</p>}
      {sp.copied && <p role="status" className="text-sm text-leaf-700">This is a copy, switched off. Edit and turn it on when ready.</p>}

      <section className="card grid grid-cols-2 gap-4 p-5 sm:grid-cols-4" aria-label="Usage">
        <div><p className="text-xs text-ink-soft">Times used</p><p className="tnum text-xl font-bold">{o.usedCount}{o.usageLimit ? <span className="text-sm font-normal text-ink-soft"> / {o.usageLimit}</span> : null}</p></div>
        <div><p className="text-xs text-ink-soft">Sold orders</p><p className="tnum text-xl font-bold">{s?.orders ?? 0}</p></div>
        <div><p className="text-xs text-ink-soft">{o.type === "FREE_GIFT" ? "Gifts given" : "Discount given"}</p><p className="tnum text-xl font-bold">{o.type === "FREE_GIFT" ? s?.gifts ?? 0 : rupees(s?.discountPaise ?? 0)}</p></div>
        <div><p className="text-xs text-ink-soft">Revenue with offer</p><p className="tnum text-xl font-bold">{rupees(s?.revenuePaise ?? 0)}</p></div>
        {recent.length > 0 && (
          <div className="col-span-2 text-sm sm:col-span-4">
            <p className="text-xs text-ink-soft">Latest orders</p>
            <p className="flex flex-wrap gap-x-3 gap-y-1">{recent.map((r) => <Link key={r.id} href={`/admin/orders/${r.id}`} className="tnum underline">{r.number}</Link>)}</p>
          </div>
        )}
      </section>

      <OfferForm initial={initial} options={options} />
    </div>
  );
}
