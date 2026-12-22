"use client";

import { useServerForm } from "@/components/useServerForm";
import { useRef, useState } from "react";
import type { Product } from "@prisma/client";
import { saveProduct } from "../../../actions";
import { toIstInput } from "@/lib/core/ist";

const DEFAULT_NUTRITION = ["Energy", "Protein", "Carbohydrate", "of which sugars", "Dietary fibre", "Total fat", "Sodium"].map((label) => ({ label, value: "" }));

export function ProductForm({ categories, product }: { categories: { id: string; name: string }[]; product: Product | null }) {
  const [state, onSubmit, pending] = useServerForm(saveProduct);
  const [nutrition, setNutrition] = useState<{ label: string; value: string }[]>(product ? JSON.parse(product.nutrition) : DEFAULT_NUTRITION);
  const p = product;
  const [goLive, setGoLive] = useState(toIstInput(p?.publishAt));
  const [hideOn, setHideOn] = useState(toIstInput(p?.unpublishAt));
  // New products: fill the URL slug from the name until staff type in the slug box themselves.
  const slugRef = useRef<HTMLInputElement>(null);
  const [slugEdited, setSlugEdited] = useState(Boolean(p));
  const slugify = (name: string) => name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  const scheduleError = goLive && hideOn && hideOn <= goLive ? "“Hide on” must be after “Go live on”." : null;
  return (
    <form onSubmit={onSubmit} className="card grid gap-5 p-5">
      {p && <input type="hidden" name="id" value={p.id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <F name="name" label="Product name"><input id="name" name="name" defaultValue={p?.name} className="input" required onChange={(e) => { if (!slugEdited && slugRef.current) slugRef.current.value = slugify(e.target.value); }} /></F>
        <F name="slug" label="URL slug (web address)"><input id="slug" name="slug" ref={slugRef} defaultValue={p?.slug} className="input font-mono" required pattern="[a-z0-9\-]+" title="Lowercase letters, numbers and hyphens only, e.g. ragi-noodles-200g" onChange={() => setSlugEdited(true)} /></F>
        <F name="categoryId" label="Category">
          <select id="categoryId" name="categoryId" defaultValue={p?.categoryId} className="input">{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        </F>
        <F name="milletType" label="Main millet"><input id="milletType" name="milletType" defaultValue={p?.milletType ?? ""} className="input" placeholder="Ragi (finger millet)" /></F>
        <F name="shortDesc" label="Short description (cards and search results)" wide><input id="shortDesc" name="shortDesc" defaultValue={p?.shortDesc} className="input" required /></F>
        <F name="description" label="Full description" wide><textarea id="description" name="description" defaultValue={p?.description} className="input min-h-28" required /></F>
        <F name="ingredients" label="Ingredients (as on pack)" wide><textarea id="ingredients" name="ingredients" defaultValue={p?.ingredients} className="input min-h-20" required /></F>
        <F name="allergens" label="Allergen information" wide><input id="allergens" name="allergens" defaultValue={p?.allergens ?? ""} className="input" /></F>
        <F name="howToCook" label="How to cook"><textarea id="howToCook" name="howToCook" defaultValue={p?.howToCook ?? ""} className="input min-h-20" /></F>
        <F name="storage" label="Storage instructions"><textarea id="storage" name="storage" defaultValue={p?.storage ?? ""} className="input min-h-20" /></F>
        <F name="tags" label="Tags (comma separated)"><input id="tags" name="tags" defaultValue={p?.tags} className="input" placeholder="vegan,no-maida,no-palm-oil,kids,high-fibre" /><span className="mt-1 block text-xs text-ink-soft">Age groups (one filter on the store): age-toddlers, kids (3–12), age-teens, age-adults, age-seniors. Set only what the label says.</span></F>
        <F name="shelfLifeDays" label="Shelf life (days)"><input id="shelfLifeDays" name="shelfLifeDays" type="number" defaultValue={p?.shelfLifeDays ?? 180} className="input" required /></F>
        <F name="countryOfOrigin" label="Country of origin"><input id="countryOfOrigin" name="countryOfOrigin" defaultValue={p?.countryOfOrigin ?? "India"} className="input" required /></F>
        <F name="specSheetUrl" label="Spec sheet link (for business buyers)"><input id="specSheetUrl" name="specSheetUrl" type="url" defaultValue={p?.specSheetUrl ?? ""} className="input" placeholder="https://… (PDF)" /></F>
        <F name="labReportUrl" label="Lab report link (for business buyers)"><input id="labReportUrl" name="labReportUrl" type="url" defaultValue={p?.labReportUrl ?? ""} className="input" placeholder="https://… (PDF)" /></F>
        <F name="hsnCode" label="HSN code"><input id="hsnCode" name="hsnCode" defaultValue={p?.hsnCode ?? "1902"} className="input font-mono" required /></F>
        <F name="gstRatePct" label="GST rate %">
          <select id="gstRatePct" name="gstRatePct" defaultValue={p?.gstRatePct ?? 12} className="input">{[0, 5, 12, 18, 28].map((r) => <option key={r} value={r}>{r}%</option>)}</select>
        </F>
        {p?.imageUrl && /\/api\/media\/products\/[a-f0-9]{32}\.(jpg|png|webp)$/.test(p.imageUrl) ? (
          <div>
            <span className="label">Photo</span>
            <input key={p.imageUrl} type="hidden" name="imageUrl" value={p.imageUrl} />
            <p className="py-2.5 text-sm text-ink-soft">Uploaded photo in use. Replace or remove it in the Product photo box above.</p>
          </div>
        ) : (
          <F name="imageUrl" label="Photo URL (or upload one above; blank shows the illustration)"><input key={p?.imageUrl ?? ""} id="imageUrl" name="imageUrl" defaultValue={p?.imageUrl ?? ""} className="input" type="url" /></F>
        )}
        <F name="imageColor" label="Illustration colour"><input id="imageColor" name="imageColor" type="color" defaultValue={p?.imageColor ?? "#d9c27a"} className="h-10 w-20 rounded border border-line" /></F>
        <F name="seoTitle" label="SEO title"><input id="seoTitle" name="seoTitle" defaultValue={p?.seoTitle ?? ""} className="input" /></F>
        <F name="seoDesc" label="SEO description"><input id="seoDesc" name="seoDesc" defaultValue={p?.seoDesc ?? ""} className="input" /></F>
      </div>

      <fieldset className="grid gap-2">
        <legend className="label">Nutrition per 100 g (copy from the pack label)</legend>
        {nutrition.map((n, i) => (
          <div key={i} className="flex gap-2">
            <input name="nutLabel" aria-label="Nutrient" value={n.label} onChange={(e) => setNutrition((ns) => ns.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} className="input" />
            <input name="nutValue" aria-label="Value" value={n.value} onChange={(e) => setNutrition((ns) => ns.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} className="input" placeholder="e.g. 12.4 g" />
            <button type="button" className="btn-ghost px-3" onClick={() => setNutrition((ns) => ns.filter((_, j) => j !== i))} aria-label="Remove row">×</button>
          </div>
        ))}
        <button type="button" className="btn-ghost justify-self-start" onClick={() => setNutrition((ns) => [...ns, { label: "", value: "" }])}>Add row</button>
        <p className="text-xs text-ink-soft">Rows without a number (like “— g”) are hidden from customers. With no numbers at all, the product page says the values are on the pack label.</p>
      </fieldset>

      <fieldset className="grid gap-3 rounded-lg border border-line p-4">
        <legend className="label px-1">Schedule (optional, India time)</legend>
        <p className="-mt-1 text-xs text-ink-soft">With “Live on store” ticked, the product appears at “Go live on” and disappears at “Hide on”. Leave both empty to show it straight away and keep it up.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="publishAt" className="label">Go live on</label>
            <div className="flex gap-2">
              <input id="publishAt" name="publishAt" type="datetime-local" value={goLive} onChange={(e) => setGoLive(e.target.value)} className="input" />
              {goLive && <button type="button" className="btn-ghost px-3" onClick={() => setGoLive("")} aria-label="Clear go live date">×</button>}
            </div>
          </div>
          <div>
            <label htmlFor="unpublishAt" className="label">Hide on</label>
            <div className="flex gap-2">
              <input id="unpublishAt" name="unpublishAt" type="datetime-local" value={hideOn} min={goLive || undefined} onChange={(e) => setHideOn(e.target.value)} className="input" aria-invalid={!!scheduleError} aria-describedby={scheduleError ? "schedule-err" : undefined} />
              {hideOn && <button type="button" className="btn-ghost px-3" onClick={() => setHideOn("")} aria-label="Clear hide date">×</button>}
            </div>
          </div>
        </div>
        {scheduleError && <p id="schedule-err" className="text-sm text-red-700" role="alert">{scheduleError}</p>}
      </fieldset>

      <div className="flex flex-wrap gap-5 text-sm">
        {[["isActive", "Live on store", p?.isActive ?? true], ["isBestSeller", "Best seller", p?.isBestSeller], ["isCombo", "Combo pack", p?.isCombo], ["isVeg", "Vegetarian", p?.isVeg ?? true]].map(([n, l, c]) => (
          <label key={n as string} className="flex items-center gap-2"><input key={String(c)} type="checkbox" name={n as string} defaultChecked={!!c} className="accent-leaf-700" />{l as string}</label>
        ))}
      </div>
      {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{state.error}</p>}
      {state && "ok" in state && state.ok && <p role="status" className="text-sm text-leaf-700">{("message" in state && state.message) || "Saved."}</p>}
      <button className="btn-primary justify-self-start" disabled={pending || !!scheduleError}>{pending ? "Saving…" : p ? "Save product" : "Create product"}</button>
    </form>
  );
}

function F({ name, label, children, wide }: { name: string; label: string; children?: React.ReactNode; wide?: boolean }) {
  return <div className={wide ? "sm:col-span-2" : ""}><label htmlFor={name} className="label">{label}</label>{children}</div>;
}
