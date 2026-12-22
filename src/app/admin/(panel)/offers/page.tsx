import Link from "next/link";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { describeOffer, OFFER_TYPE_LABEL, type OfferType } from "@/lib/marketing/offerText";
import { pageGuard } from "../guard";
import { ActionForm } from "../products/ActionForm";
import { toggleOffer, duplicateOffer, deleteOffer } from "../../offerActions";
import { offerStatus, offerStats, offerFormOptions, targetNames, nice } from "./data";

export const metadata = { title: "Automatic offers" };

export default async function Offers({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  await pageGuard("coupons");
  const { deleted } = await searchParams;
  const now = new Date();
  const [offers, stats, options] = await Promise.all([
    db.offer.findMany({ orderBy: [{ isActive: "desc" }, { priority: "desc" }, { createdAt: "desc" }] }),
    offerStats(),
    offerFormOptions(),
  ]);
  const giftName = (id: string | null) => options.variants.find((v) => v.id === id)?.name;
  return (
    <div className="grid max-w-5xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Automatic offers</h1>
          <p className="text-sm text-ink-soft">Discounts that apply in the cart without a code (retail only). The customer always gets the best combination: one discount offer, plus one free gift.</p>
        </div>
        <Link href="/admin/offers/new" className="btn-primary">New offer</Link>
      </div>
      {deleted && <p role="status" className="text-sm text-leaf-700">Offer deleted.</p>}

      <ul className="grid gap-3">
        {offers.length === 0 && <li className="card p-5 text-sm text-ink-soft">No offers yet.</li>}
        {offers.map((o) => {
          const st = offerStatus(o, now);
          const s = stats.get(o.id);
          return (
            <li key={o.id} className="card grid gap-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="grid min-w-0 gap-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <Link href={`/admin/offers/${o.id}`} className="text-base font-bold hover:text-leaf-700">{o.name}</Link>
                    <span className={`pill ${st.cls}`}>{st.label}</span>
                    <span className="pill bg-grain-50 text-grain-700">{OFFER_TYPE_LABEL[o.type as OfferType] ?? o.type}</span>
                    {o.showCountdown && <span className="pill bg-candy-100 text-[#b23a6a]">Countdown</span>}
                  </p>
                  <p className="text-sm font-semibold">“{o.label}”</p>
                  <p className="text-xs text-ink-soft">{describeOffer(o, { target: targetNames(o, options), gift: giftName(o.giftVariantId) })}</p>
                  <p className="tnum text-xs text-ink-soft">
                    Used {o.usedCount}{o.usageLimit ? ` of ${o.usageLimit}` : " times"}{o.maxUnits != null ? ` · ${o.unitsUsed} of ${o.maxUnits} units sold` : ""} · {o.startsAt ? `from ${nice(o.startsAt)}` : "no start date"} · {o.endsAt ? `until ${nice(o.endsAt)}` : "no end date"} · priority {o.priority}
                  </p>
                  <p className="tnum text-xs">
                    <b>{s?.orders ?? 0}</b> sold order{s?.orders === 1 ? "" : "s"} · {o.type === "FREE_GIFT" ? <><b>{s?.gifts ?? 0}</b> gifts given</> : <><b>{rupees(s?.discountPaise ?? 0)}</b> discount given</>} · <b>{rupees(s?.revenuePaise ?? 0)}</b> revenue with this offer
                  </p>
                </div>
                <div className="flex flex-wrap items-start gap-2">
                  <Link href={`/admin/offers/${o.id}`} className="btn-ghost">Edit</Link>
                  <ActionForm action={toggleOffer} className="grid gap-1">
                    <input type="hidden" name="id" value={o.id} />
                    <button className="btn-ghost" aria-label={`${o.isActive ? "Turn off" : "Turn on"} offer ${o.name}`}>{o.isActive ? "Turn off" : "Turn on"}</button>
                  </ActionForm>
                  <ActionForm action={duplicateOffer} className="grid gap-1">
                    <input type="hidden" name="id" value={o.id} />
                    <button className="btn-ghost" aria-label={`Duplicate offer ${o.name}`}>Duplicate</button>
                  </ActionForm>
                  <ActionForm
                    action={deleteOffer}
                    confirm={o.usedCount > 0 ? `${o.name} has been used, so it can't be deleted. Turn it off instead?` : `Delete offer ${o.name}? This can't be undone.`}
                    className="grid max-w-xs gap-1"
                  >
                    <input type="hidden" name="id" value={o.id} />
                    <button className="btn-ghost text-red-700 hover:border-red-400" aria-label={`Delete offer ${o.name}`}>Delete</button>
                  </ActionForm>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
