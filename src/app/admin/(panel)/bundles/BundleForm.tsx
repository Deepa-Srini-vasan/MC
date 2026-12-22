"use client";

import { useState } from "react";
import { useServerForm } from "@/components/useServerForm";
import { describeBox, BOX_SIZE_MAX, BOX_SIZE_MIN, BOX_PCT_MAX } from "@/lib/catalog/bundleMath";
import { saveBundle } from "../../bundleActions";
import type { BundleFormOptions } from "./data";

export type BundleFormValues = {
  id?: string;
  name: string;
  slug: string;
  description: string;
  image: string | null;
  pricing: "FIXED_PRICE" | "PERCENT_OFF";
  value: number;
  boxSize: number;
  maxPerItem: number;
  categoryIds: string[];
  productIds: string[];
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  sortOrder: number;
};

export function BundleForm({ initial, options }: { initial: BundleFormValues; options: BundleFormOptions }) {
  const [state, onSubmit, pending] = useServerForm(saveBundle);
  const [pricing, setPricing] = useState(initial.pricing);
  const [value, setValue] = useState(initial.value ? String(initial.pricing === "FIXED_PRICE" ? initial.value / 100 : initial.value) : "");
  const [boxSize, setBoxSize] = useState(String(initial.boxSize || 5));
  const [cats, setCats] = useState<string[]>(initial.categoryIds);
  const [prods, setProds] = useState<string[]>(initial.productIds);
  const [filter, setFilter] = useState("");
  const toggle = (arr: string[], v: string) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const f = (k: string) => `bf-${k}`;
  const shownProducts = filter ? options.products.filter((p) => p.name.toLowerCase().includes(filter.toLowerCase()) || prods.includes(p.id)) : options.products;
  const preview = describeBox({ pricing, value: pricing === "FIXED_PRICE" ? Math.round(Number(value || 0) * 100) : Number(value || 0), boxSize: Number(boxSize || 0) });
  const viaCategory = new Set(options.products.filter((p) => cats.includes(p.categoryId)).map((p) => p.id));

  return (
    <form onSubmit={onSubmit} className="grid gap-5" aria-busy={pending} encType="multipart/form-data">
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <fieldset disabled={pending} className="contents">
        <section className="card grid gap-3 p-5 sm:grid-cols-2">
          <h2 className="font-bold sm:col-span-2">Box</h2>
          <div><label className="label" htmlFor={f("name")}>Name (shown to customers)</label><input id={f("name")} name="name" defaultValue={initial.name} required maxLength={80} className="input" placeholder="Snack box — any 5" /></div>
          <div>
            <label className="label" htmlFor={f("slug")}>Web address</label>
            <div className="flex items-center gap-1 text-sm"><span className="text-ink-faint">/boxes/</span><input id={f("slug")} name="slug" defaultValue={initial.slug} maxLength={60} className="input" placeholder="made from the name" pattern="[a-z0-9\-]*" /></div>
          </div>
          <div className="sm:col-span-2"><label className="label" htmlFor={f("desc")}>Short description</label><textarea id={f("desc")} name="description" defaultValue={initial.description} maxLength={400} rows={2} className="input" placeholder="Mix any 5 snack packs for one box price." /></div>
          <div className="sm:col-span-2 grid gap-2">
            <label className="label" htmlFor={f("image")}>Picture (JPG, PNG or WebP, under 5 MB; 4:3 looks best)</label>
            {initial.image && (
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={initial.image} alt="" className="h-16 w-20 rounded-lg object-cover" />
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="removeImage" className="accent-leaf-700" /> Remove picture</label>
              </div>
            )}
            <input id={f("image")} name="image" type="file" accept="image/jpeg,image/png,image/webp" className="text-sm" />
          </div>
        </section>

        <section className="card grid gap-3 p-5 sm:grid-cols-2">
          <h2 className="font-bold sm:col-span-2">Price</h2>
          <div className="sm:col-span-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Pricing">
            {([["FIXED_PRICE", "Fixed box price"], ["PERCENT_OFF", "Percent off the packs"]] as const).map(([k, l]) => (
              <label key={k} className={`pill cursor-pointer border px-3 py-1.5 text-[13px] ${pricing === k ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white text-ink-soft"}`}>
                <input type="radio" name="pricing" value={k} checked={pricing === k} onChange={() => { setPricing(k); setValue(""); }} className="sr-only" />
                {l}
              </label>
            ))}
          </div>
          <div>
            <label className="label" htmlFor={f("value")}>{pricing === "FIXED_PRICE" ? "Box price ₹ (GST included)" : "Percent off"}</label>
            <input id={f("value")} name="value" type="number" min={1} max={pricing === "FIXED_PRICE" ? undefined : BOX_PCT_MAX} step={pricing === "FIXED_PRICE" ? "0.01" : "1"} value={value} onChange={(e) => setValue(e.target.value)} className="input tnum" required />
          </div>
          <div>
            <label className="label" htmlFor={f("size")}>Packs in a box ({BOX_SIZE_MIN}–{BOX_SIZE_MAX})</label>
            <input id={f("size")} name="boxSize" type="number" min={BOX_SIZE_MIN} max={BOX_SIZE_MAX} value={boxSize} onChange={(e) => setBoxSize(e.target.value)} className="input tnum" required />
          </div>
          <div>
            <label className="label" htmlFor={f("max")}>Max of each pack (0 = no limit)</label>
            <input id={f("max")} name="maxPerItem" type="number" min={0} max={BOX_SIZE_MAX} defaultValue={initial.maxPerItem} className="input tnum" />
          </div>
          <p className="self-end rounded-lg bg-grain-50 px-3 py-2 text-sm font-semibold" aria-live="polite">Customers see: “{preview}”</p>
          <p className="text-xs text-ink-soft sm:col-span-2">
            A fixed price never adds to the bill: if the packs picked cost less than the box price, the customer pays the packs’ price. Packs in a box don’t get automatic offers or coupons; pay-online discount, Club points and free shipping still apply.
          </p>
        </section>

        <section className="card grid gap-3 p-5">
          <h2 className="font-bold">Packs customers can pick</h2>
          <p className="text-xs text-ink-soft">Every pack size of the chosen products (and of every product in the chosen categories) that is on sale and in stock.</p>
          <div>
            <span className="label">Categories</span>
            <div className="flex flex-wrap gap-2">
              {options.categories.map((c) => (
                <label key={c.id} className={`pill cursor-pointer border px-3 py-1.5 text-[13px] ${cats.includes(c.id) ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white text-ink-soft"}`}>
                  <input type="checkbox" name="categoryIds" value={c.id} checked={cats.includes(c.id)} onChange={() => setCats((x) => toggle(x, c.id))} className="sr-only" />
                  {c.name}
                </label>
              ))}
            </div>
          </div>
          <div className="grid gap-2">
            <span className="label">Products {prods.length > 0 && <span className="font-normal text-ink-faint">({prods.length} picked)</span>}</span>
            {options.products.length > 8 && <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} className="input" placeholder="Filter products…" aria-label="Filter products" />}
            <div className="grid max-h-72 gap-1 overflow-y-auto rounded-lg border border-line p-2 sm:grid-cols-2">
              {shownProducts.map((p) => (
                <label key={p.id} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-leaf-50">
                  <input type="checkbox" name="productIds" value={p.id} checked={prods.includes(p.id)} onChange={() => setProds((x) => toggle(x, p.id))} className="accent-leaf-700" />
                  <span>
                    {p.name}
                    {!p.isActive && <span className="text-ink-faint"> (not on sale)</span>}
                    {viaCategory.has(p.id) && !prods.includes(p.id) && <span className="text-ink-faint"> (in a chosen category)</span>}
                  </span>
                </label>
              ))}
            </div>
          </div>
        </section>

        <section className="card grid gap-3 p-5 sm:grid-cols-3">
          <h2 className="font-bold sm:col-span-3">Schedule & display</h2>
          <div><label className="label" htmlFor={f("start")}>Starts on (optional)</label><input id={f("start")} name="startsAt" type="date" defaultValue={initial.startsAt} className="input" /></div>
          <div><label className="label" htmlFor={f("end")}>Ends on (optional)</label><input id={f("end")} name="endsAt" type="date" defaultValue={initial.endsAt} className="input" /></div>
          <div><label className="label" htmlFor={f("sort")}>Sort order</label><input id={f("sort")} name="sortOrder" type="number" min={-1000} max={1000} defaultValue={initial.sortOrder} className="input tnum" /></div>
          <label className="flex items-center gap-2 text-sm font-semibold sm:col-span-3"><input type="checkbox" name="isActive" defaultChecked={initial.isActive} className="accent-leaf-700" /> Live on the store (within the dates above)</label>
        </section>
      </fieldset>
      {state?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>}
      {!state?.error && state?.message && <p role="status" className="text-sm text-leaf-700">{state.message}</p>}
      <button className="btn-primary justify-self-start" disabled={pending}>{pending ? "Saving…" : initial.id ? "Save box" : "Create box"}</button>
    </form>
  );
}
