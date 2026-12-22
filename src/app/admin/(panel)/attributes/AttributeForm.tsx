"use client";

import { useState } from "react";
import { useServerForm } from "@/components/useServerForm";
import { saveAttribute } from "../../attributeActions";
import { ATTRIBUTE_LIMITS, ATTRIBUTE_TYPES, ATTRIBUTE_TYPE_LABEL, FILTERABLE_TYPES, type AttrOption, type AttributeType } from "@/lib/catalog/attributeRules";

export type AttributeFormValues = {
  id?: string; name: string; nameTa: string; nameHi: string; type: AttributeType; unit: string; unitTa: string; unitHi: string;
  options: AttrOption[]; showOnProduct: boolean; filterable: boolean; categoryIds: string[]; sort: number; inUse: number;
};

export const NEW_ATTRIBUTE: AttributeFormValues = {
  name: "", nameTa: "", nameHi: "", type: "CHOICE", unit: "", unitTa: "", unitHi: "", options: [], showOnProduct: true, filterable: false, categoryIds: [], sort: 0, inUse: 0,
};

type Row = AttrOption & { k: number };
let nextK = 1;
const blank = (): Row => ({ k: nextK++, code: "", en: "" });

/** Add or edit an attribute. Choice codes stay hidden and fixed, so renaming a choice keeps filter links and product values. */
export function AttributeForm({ initial, categories }: { initial: AttributeFormValues; categories: { id: string; name: string }[] }) {
  const [state, onSubmit, pending] = useServerForm(saveAttribute);
  const [type, setType] = useState<AttributeType>(initial.type);
  const [rows, setRows] = useState<Row[]>(() => (initial.options.length ? initial.options.map((o) => ({ ...o, k: nextK++ })) : [blank(), blank(), blank()]));
  const k = initial.id ?? "new";
  const typeLocked = !!initial.id && initial.inUse > 0;
  const choice = type === "CHOICE" || type === "MULTI";
  const setRow = (i: number, patch: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <form onSubmit={onSubmit} className="grid gap-4" key={!initial.id && state?.ok ? state.at : undefined}>
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <fieldset disabled={pending} className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor={`at-name-${k}`} className="label">Name</label>
            <input id={`at-name-${k}`} name="name" defaultValue={initial.name} required maxLength={ATTRIBUTE_LIMITS.nameMax} placeholder="Spice level" className="input" />
          </div>
          <div>
            <label htmlFor={`at-ta-${k}`} className="label">Name in Tamil (optional)</label>
            <input id={`at-ta-${k}`} name="nameTa" defaultValue={initial.nameTa} maxLength={ATTRIBUTE_LIMITS.nameMax} className="input" />
          </div>
          <div>
            <label htmlFor={`at-hi-${k}`} className="label">Name in Hindi (optional)</label>
            <input id={`at-hi-${k}`} name="nameHi" defaultValue={initial.nameHi} maxLength={ATTRIBUTE_LIMITS.nameMax} className="input" />
          </div>
        </div>

        <fieldset className="grid gap-2">
          <legend className="label">What kind of value?</legend>
          {typeLocked && <input type="hidden" name="type" value={type} />}
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {ATTRIBUTE_TYPES.map((t) => (
              <label key={t} className={`flex gap-2 rounded-xl border p-3 text-sm ${type === t ? "border-leaf-700 bg-leaf-50" : "border-line"} ${typeLocked && type !== t ? "opacity-50" : ""}`}>
                <input type="radio" name={typeLocked ? undefined : "type"} value={t} checked={type === t} disabled={typeLocked} onChange={() => setType(t)} className="mt-0.5 accent-leaf-700" />
                <span><b>{ATTRIBUTE_TYPE_LABEL[t].label}</b><span className="block text-xs text-ink-soft">{ATTRIBUTE_TYPE_LABEL[t].hint}</span></span>
              </label>
            ))}
          </div>
          {typeLocked && <p className="text-xs text-ink-soft">The kind can&apos;t change because {initial.inUse} product{initial.inUse === 1 ? " has" : "s have"} a value.</p>}
        </fieldset>

        {type === "NUMBER" && (
          <div className="grid gap-3 sm:grid-cols-3">
            {([["unit", "Unit", "minutes"], ["unitTa", "Unit in Tamil", "நிமிடங்கள்"], ["unitHi", "Unit in Hindi", "मिनट"]] as const).map(([n, l, ph]) => (
              <div key={n}>
                <label htmlFor={`at-${n}-${k}`} className="label">{l} (optional)</label>
                <input id={`at-${n}-${k}`} name={n} defaultValue={initial[n]} maxLength={ATTRIBUTE_LIMITS.unitMax} placeholder={ph} className="input" />
              </div>
            ))}
          </div>
        )}

        {choice && (
          <fieldset className="grid gap-2">
            <legend className="label">Choices</legend>
            <div className="hidden gap-2 text-xs font-semibold text-ink-soft sm:grid sm:grid-cols-[1fr_1fr_1fr_auto]"><span>English</span><span>Tamil (optional)</span><span>Hindi (optional)</span><span className="w-16" /></div>
            {rows.map((r, i) => (
              <div key={r.k} className="grid gap-2 rounded-xl border border-line p-2 sm:grid-cols-[1fr_1fr_1fr_auto] sm:border-0 sm:p-0">
                <input type="hidden" name="optCode" value={r.code} />
                <input name="optEn" value={r.en} onChange={(e) => setRow(i, { en: e.target.value })} maxLength={ATTRIBUTE_LIMITS.optionMax} aria-label={`Choice ${i + 1} in English`} placeholder={i === 0 ? "Mild" : ""} className="input" />
                <input name="optTa" value={r.ta ?? ""} onChange={(e) => setRow(i, { ta: e.target.value })} maxLength={ATTRIBUTE_LIMITS.optionMax} aria-label={`Choice ${i + 1} in Tamil`} className="input" />
                <input name="optHi" value={r.hi ?? ""} onChange={(e) => setRow(i, { hi: e.target.value })} maxLength={ATTRIBUTE_LIMITS.optionMax} aria-label={`Choice ${i + 1} in Hindi`} className="input" />
                <button type="button" onClick={() => setRows((x) => x.filter((_, j) => j !== i))} className="w-16 text-xs text-red-700 underline" aria-label={`Remove choice ${i + 1}${r.en ? ` (${r.en})` : ""}`}>Remove</button>
              </div>
            ))}
            {rows.length < ATTRIBUTE_LIMITS.optionsMax && <button type="button" onClick={() => setRows((x) => [...x, blank()])} className="justify-self-start text-sm font-bold text-leaf-700 underline">+ Add a choice</button>}
            {initial.id && <p className="text-xs text-ink-soft">Renaming a choice keeps it on products. Removing one takes it off every product that has it.</p>}
          </fieldset>
        )}

        <fieldset className="grid gap-2">
          <legend className="label">For products in</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {categories.map((c) => (
              <label key={c.id} className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" name="categoryIds" value={c.id} defaultChecked={!initial.categoryIds.length || initial.categoryIds.includes(c.id)} className="accent-leaf-700" /> {c.name}
              </label>
            ))}
          </div>
          <p className="text-xs text-ink-soft">Only these categories show it on the product form and as a filter.</p>
        </fieldset>

        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_160px] sm:items-start">
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="showOnProduct" defaultChecked={initial.showOnProduct} className="mt-0.5 accent-leaf-700" />
            <span><b>Show to shoppers</b><span className="block text-xs text-ink-soft">In “Product details” on the product page and in Compare.</span></span>
          </label>
          <label className={`flex items-start gap-2 text-sm ${FILTERABLE_TYPES.includes(type) ? "" : "opacity-50"}`}>
            <input type="checkbox" name="filterable" defaultChecked={initial.filterable} disabled={!FILTERABLE_TYPES.includes(type)} className="mt-0.5 accent-leaf-700" />
            <span><b>Use as a store filter</b><span className="block text-xs text-ink-soft">{FILTERABLE_TYPES.includes(type) ? "On category and search pages, with only the choices products have." : "Only Yes / No and choice lists can be filters."}</span></span>
          </label>
          <div>
            <label htmlFor={`at-sort-${k}`} className="label">Order</label>
            <input id={`at-sort-${k}`} name="sort" type="number" min={0} max={999} defaultValue={initial.sort} className="input tnum" />
          </div>
        </div>
      </fieldset>
      {state?.error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>}
      {!state?.error && state?.message && <p role="status" className="rounded-xl bg-leaf-50 px-3 py-2 text-sm text-leaf-800">{state.message}</p>}
      <button className="btn-primary justify-self-start disabled:opacity-50" disabled={pending}>{pending ? "Saving…" : initial.id ? "Save" : "Add attribute"}</button>
    </form>
  );
}
