"use client";

import { useMemo, useState } from "react";
import { useServerForm } from "@/components/useServerForm";
import { OFFER_TYPES, OFFER_TYPE_LABEL, describeOffer, type OfferType } from "@/lib/marketing/offerText";
import { saveOffer } from "../../offerActions";
import type { OfferFormOptions } from "./data";

const TIERS = [
  { key: "MEMBER", label: "Member" },
  { key: "SILVER", label: "Silver" },
  { key: "GOLD", label: "Gold" },
  { key: "PLATINUM", label: "Platinum" },
];

export type OfferFormValues = {
  id?: string;
  name: string;
  label: string;
  type: OfferType;
  value: number;
  maxDiscountPaise: number | null;
  minCartPaise: number;
  appliesTo: string;
  targetIds: string[];
  buyQty: number;
  getQty: number;
  giftVariantId: string | null;
  stackWithCoupon: boolean;
  firstOrderOnly: boolean;
  tiers: string[];
  priority: number;
  usageLimit: number | null;
  usedCount: number;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  showCountdown: boolean;
};

const isPct = (t: string) => t === "PRODUCT_PERCENT" || t === "CART_PERCENT";
const toRupees = (p: number | null) => (p == null ? "" : String(p / 100));

export function OfferForm({ initial, options, minDate }: { initial: OfferFormValues; options: OfferFormOptions; minDate?: string }) {
  const [state, onSubmit, pending] = useServerForm(saveOffer);
  const [type, setType] = useState<OfferType>(initial.type);
  const [value, setValue] = useState(initial.type === "CART_FLAT" || initial.type === "BUNDLE_PRICE" ? toRupees(initial.value) : initial.value ? String(initial.value) : "");
  const [maxDiscount, setMaxDiscount] = useState(toRupees(initial.maxDiscountPaise));
  const [minCart, setMinCart] = useState(initial.minCartPaise ? toRupees(initial.minCartPaise) : "");
  const [appliesTo, setAppliesTo] = useState(initial.appliesTo);
  const [targets, setTargets] = useState<string[]>(initial.targetIds);
  const [buyQty, setBuyQty] = useState(String(initial.buyQty || 2));
  const [getQty, setGetQty] = useState(String(initial.getQty || 1));
  const [gift, setGift] = useState(initial.giftVariantId ?? "");
  const [stack, setStack] = useState(initial.stackWithCoupon);
  const [firstOnly, setFirstOnly] = useState(initial.firstOrderOnly);
  const [tiers, setTiers] = useState<string[]>(initial.tiers.length ? initial.tiers : TIERS.map((t) => t.key));
  const [filter, setFilter] = useState("");
  const [endDate, setEndDate] = useState(initial.endsAt);
  const [countdown, setCountdown] = useState(initial.showCountdown);

  const list = useMemo(
    () => (appliesTo === "CATEGORY" ? options.categories : appliesTo === "PRODUCT" ? options.products : appliesTo === "VARIANT" ? options.variants : []),
    [appliesTo, options],
  );
  const shown = filter ? list.filter((x) => x.name.toLowerCase().includes(filter.toLowerCase()) || targets.includes(x.id)) : list;
  const targetName = useMemo(() => {
    const names = targets.map((id) => list.find((x) => x.id === id)?.name).filter(Boolean) as string[];
    return names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ");
  }, [targets, list]);
  const preview = describeOffer(
    {
      type,
      value: type === "CART_FLAT" || type === "BUNDLE_PRICE" ? Math.round(Number(value || 0) * 100) : Number(value || 0),
      maxDiscountPaise: isPct(type) && maxDiscount ? Math.round(Number(maxDiscount) * 100) : null,
      minCartPaise: Math.round(Number(minCart || 0) * 100),
      appliesTo, buyQty: Number(buyQty || 0), getQty: Number(getQty || 0), stackWithCoupon: stack, firstOrderOnly: firstOnly,
      tiers: tiers.length === TIERS.length ? "" : tiers.join(","),
    },
    { target: targetName || undefined, gift: options.variants.find((v) => v.id === gift)?.name },
  );
  const toggle = (arr: string[], v: string) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const f = (k: string) => `of-${k}`;

  return (
    <form onSubmit={onSubmit} className="grid gap-5" aria-busy={pending}>
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <fieldset disabled={pending} className="contents">
        <section className="card grid gap-3 p-5 sm:grid-cols-2">
          <h2 className="font-bold sm:col-span-2">Offer</h2>
          <div><label className="label" htmlFor={f("name")}>Internal name</label><input id={f("name")} name="name" defaultValue={initial.name} required maxLength={80} className="input" placeholder="Noodles B2G1 — Diwali" /></div>
          <div><label className="label" htmlFor={f("label")}>Label shown to customers</label><input id={f("label")} name="label" defaultValue={initial.label} required maxLength={80} className="input" placeholder="Buy 2 Get 1 Free on noodles" /></div>
          <div className="sm:col-span-2">
            <span className="label" id={f("type-l")}>Type</span>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby={f("type-l")}>
              {OFFER_TYPES.map((t) => (
                <label key={t} className={`pill cursor-pointer border px-3 py-1.5 text-[13px] ${type === t ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white text-ink-soft"}`}>
                  <input type="radio" name="type" value={t} checked={type === t} onChange={() => setType(t)} className="sr-only" />
                  {OFFER_TYPE_LABEL[t]}
                </label>
              ))}
            </div>
          </div>

          {type === "BUY_X_GET_Y" && (
            <>
              <div><label className="label" htmlFor={f("buy")}>Buy (units)</label><input id={f("buy")} name="buyQty" type="number" min={1} max={20} value={buyQty} onChange={(e) => setBuyQty(e.target.value)} className="input tnum" required /></div>
              <div><label className="label" htmlFor={f("get")}>Get free (units)</label><input id={f("get")} name="getQty" type="number" min={1} max={20} value={getQty} onChange={(e) => setGetQty(e.target.value)} className="input tnum" required /></div>
              <p className="text-xs text-ink-soft sm:col-span-2">Mixed packs count together; the cheapest units in each group are the free ones. Repeats (Buy 4 get 2, …).</p>
            </>
          )}
          {type === "BUNDLE_PRICE" && (
            <>
              <div><label className="label" htmlFor={f("set")}>Units in the set</label><input id={f("set")} name="buyQty" type="number" min={2} max={20} value={buyQty} onChange={(e) => setBuyQty(e.target.value)} className="input tnum" required /></div>
              <div><label className="label" htmlFor={f("setp")}>Price for the set ₹</label><input id={f("setp")} name="value" type="number" min={1} step="0.01" value={value} onChange={(e) => setValue(e.target.value)} className="input tnum" required /></div>
              <p className="text-xs text-ink-soft sm:col-span-2">E.g. 3 and ₹299: any 3 of the chosen packs cost ₹299 together; 6 cost ₹598. Choose the range under “Applies to”. A set is only cheaper if its packs cost more than the set price.</p>
            </>
          )}
          {(isPct(type) || type === "CART_FLAT") && (
            <div>
              <label className="label" htmlFor={f("value")}>{type === "CART_FLAT" ? "Amount off ₹" : "Percent off"}</label>
              <input id={f("value")} name="value" type="number" min={type === "CART_FLAT" ? 1 : 1} max={type === "CART_FLAT" ? undefined : 90} step={type === "CART_FLAT" ? "0.01" : "1"} value={value} onChange={(e) => setValue(e.target.value)} className="input tnum" required />
            </div>
          )}
          {isPct(type) && (
            <div><label className="label" htmlFor={f("max")}>Max discount ₹</label><input id={f("max")} name="maxDiscount" type="number" min={1} step="0.01" value={maxDiscount} onChange={(e) => setMaxDiscount(e.target.value)} className="input tnum" placeholder="No cap" /></div>
          )}
          {type === "FREE_GIFT" && (
            <div className="sm:col-span-2">
              <label className="label" htmlFor={f("gift")}>Free pack (added × 1 at ₹0, only while in stock)</label>
              <select id={f("gift")} name="giftVariantId" value={gift} onChange={(e) => setGift(e.target.value)} className="input" required>
                <option value="">Choose a pack…</option>
                {options.variants.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.sku}){v.isActive ? "" : " — not on sale"}</option>)}
              </select>
            </div>
          )}
          <div>
            <label className="label" htmlFor={f("min")}>Minimum {appliesTo === "ALL" ? "cart" : "value of eligible items"} ₹</label>
            <input id={f("min")} name="minCart" type="number" min={0} step="0.01" value={minCart} onChange={(e) => setMinCart(e.target.value)} className="input tnum" placeholder="0" required={type === "FREE_GIFT"} />
          </div>
        </section>

        <section className="card grid gap-3 p-5">
          <h2 className="font-bold">Applies to</h2>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Applies to">
            {[["ALL", "Everything"], ["CATEGORY", "Categories"], ["PRODUCT", "Products"], ["VARIANT", "Pack sizes"]].map(([k, l]) => (
              <label key={k} className={`pill cursor-pointer border px-3 py-1.5 text-[13px] ${appliesTo === k ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white text-ink-soft"}`}>
                <input type="radio" name="appliesTo" value={k} checked={appliesTo === k} onChange={() => { setAppliesTo(k); setTargets([]); setFilter(""); }} className="sr-only" />
                {l}
              </label>
            ))}
          </div>
          {appliesTo !== "ALL" && (
            <>
              {list.length > 8 && <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} className="input" placeholder="Filter…" aria-label="Filter the list" />}
              <div className="grid max-h-72 gap-1 overflow-y-auto rounded-lg border border-line p-2 sm:grid-cols-2">
                {shown.map((x) => (
                  <label key={x.id} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-leaf-50">
                    <input type="checkbox" name="targetIds" value={x.id} checked={targets.includes(x.id)} onChange={() => setTargets((t) => toggle(t, x.id))} className="accent-leaf-700" />
                    <span>{x.name}{"isActive" in x && x.isActive === false && <span className="text-ink-faint"> (not on sale)</span>}</span>
                  </label>
                ))}
                {shown.length === 0 && <p className="text-sm text-ink-soft">Nothing matches.</p>}
              </div>
              <p className="text-xs text-ink-soft">{targets.length} selected</p>
            </>
          )}
        </section>

        <section className="card grid gap-3 p-5 sm:grid-cols-4">
          <h2 className="font-bold sm:col-span-4">Who, when and how often</h2>
          <fieldset className="sm:col-span-4">
            <legend className="label">Loyalty tiers</legend>
            <div className="flex flex-wrap gap-4">
              {TIERS.map((t) => (
                <label key={t.key} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="tiers" value={t.key} checked={tiers.includes(t.key)} onChange={() => setTiers((x) => toggle(x, t.key))} className="accent-leaf-700" />
                  {t.label}
                </label>
              ))}
            </div>
            {tiers.length === 0 && <p className="mt-1 text-xs text-red-700">Tick at least one tier, or nobody gets this offer.</p>}
          </fieldset>
          <div><label className="label" htmlFor={f("start")}>Starts on</label><input id={f("start")} name="startsAt" type="date" defaultValue={initial.startsAt} className="input" /></div>
          <div><label className="label" htmlFor={f("end")}>Ends on</label><input id={f("end")} name="endsAt" type="date" min={minDate} value={endDate} onChange={(e) => setEndDate(e.target.value)} className="input" required={countdown} /></div>
          <div><label className="label" htmlFor={f("limit")}>Usage limit (orders)</label><input id={f("limit")} name="usageLimit" type="number" min={Math.max(1, initial.usedCount)} defaultValue={initial.usageLimit ?? ""} className="input tnum" placeholder="Unlimited" /></div>
          <div><label className="label" htmlFor={f("prio")}>Priority</label><input id={f("prio")} name="priority" type="number" min={-100} max={100} defaultValue={initial.priority} className="input tnum" /></div>
          <label className="flex items-start gap-2 text-sm sm:col-span-2">
            <input type="checkbox" name="stackWithCoupon" checked={stack} onChange={(e) => setStack(e.target.checked)} className="mt-0.5 accent-leaf-700" />
            <span><b>Works with coupons</b><span className="block text-xs text-ink-soft">If off and a customer enters a coupon, they get whichever saves more.</span></span>
          </label>
          <label className="flex items-start gap-2 text-sm sm:col-span-2">
            <input type="checkbox" name="firstOrderOnly" checked={firstOnly} onChange={(e) => setFirstOnly(e.target.checked)} className="mt-0.5 accent-leaf-700" />
            <span><b>First order only</b><span className="block text-xs text-ink-soft">Customers with no earlier (uncancelled) order.</span></span>
          </label>
          <label className="flex items-start gap-2 text-sm sm:col-span-4">
            <input type="checkbox" name="showCountdown" checked={countdown} onChange={(e) => setCountdown(e.target.checked)} className="mt-0.5 accent-leaf-700" aria-describedby={f("cd-h")} />
            <span>
              <b>Show countdown (flash sale)</b>
              <span id={f("cd-h")} className="block text-xs text-ink-soft">
                A live “Ends in …” timer on product cards, the product page and a Flash sale section on the home page. Needs an end date (the offer ends at 11:59 pm India time that day).
              </span>
              {countdown && !endDate && <span role="alert" className="block text-xs font-semibold text-red-700">Set an end date for the countdown.</span>}
            </span>
          </label>
          <label className="flex items-center gap-2 text-sm sm:col-span-4">
            <input type="checkbox" name="isActive" defaultChecked={initial.isActive} className="accent-leaf-700" />
            <b>Switched on</b> <span className="text-xs text-ink-soft">(it still only runs between its dates)</span>
          </label>
          <p className="text-xs text-ink-soft sm:col-span-4">Dates are in India time. Offers don&apos;t combine with each other, except one free gift alongside one discount; the customer always gets the best combination, and priority breaks ties.</p>
        </section>

        <section className="rounded-xl border-2 border-dashed border-leaf-200 bg-leaf-50 p-4" aria-live="polite">
          <p className="text-xs font-semibold uppercase tracking-wide text-leaf-700">Rule preview</p>
          <p className="mt-1 font-semibold">{preview}</p>
        </section>

        {state?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>}
        {!state?.error && state?.message && <p role="status" className="text-sm text-leaf-700">{state.message}</p>}
        <div><button className="btn-primary" disabled={pending}>{pending ? "Saving…" : initial.id ? "Save offer" : "Create offer"}</button></div>
      </fieldset>
    </form>
  );
}
