import Link from "next/link";
import { ATTRIBUTE_LIMITS, parseOptions, type AttrDef, type AttrValue } from "@/lib/catalog/attributeRules";
import { saveProductAttributes } from "../../../attributeActions";
import { ActionForm } from "../ActionForm";

type Row = { attr: AttrDef; value: (AttrValue & { id?: string }) | null; applies: boolean };

/** "Product details" on the product edit page: one field per custom attribute (Admin → Product attributes). */
export function AttributeFields({ productId, rows }: { productId: string; rows: Row[] }) {
  return (
    <section className="card grid gap-4 p-5" aria-labelledby="pd-h">
      <div>
        <h2 id="pd-h" className="font-bold">Product details</h2>
        <p className="text-xs text-ink-soft">
          Extra details from <Link href="/admin/attributes" className="underline">Product attributes</Link>. Leave a field empty to leave it out. Shown to shoppers in “Product details” and Compare.
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-ink-soft">No attributes for this category yet. <Link href="/admin/attributes" className="underline">Add one</Link>, e.g. cooking time or spice level.</p>
      ) : (
        <ActionForm action={saveProductAttributes} className="grid gap-4">
          <input type="hidden" name="productId" value={productId} />
          <div className="grid gap-4 sm:grid-cols-2">
            {rows.map(({ attr: a, value: v, applies }) => {
              const f = `attr_${a.id}`;
              const note = !applies ? <p className="text-xs text-grain-700">Not used for this product&apos;s category any more. Clear it, or add the category to the attribute.</p> : null;
              const label = <>{a.name}{!a.showOnProduct && <span className="ml-1 text-xs font-normal text-ink-soft">(staff only)</span>}</>;
              return (
                <div key={a.id} className={a.type === "MULTI" || a.type === "TEXT" ? "sm:col-span-2" : ""}>
                  <input type="hidden" name={`present_${a.id}`} value="1" />
                  {a.type === "MULTI" ? (
                    <fieldset>
                      <legend className="label">{label}</legend>
                      <div className="flex flex-wrap gap-x-4 gap-y-1">
                        {parseOptions(a.options).map((o) => (
                          <label key={o.code} className="flex items-center gap-1.5 text-sm">
                            <input type="checkbox" name={f} value={o.code} defaultChecked={!!v?.value.split(",").includes(o.code)} className="accent-leaf-700" /> {o.en}
                          </label>
                        ))}
                      </div>
                      {note}
                    </fieldset>
                  ) : (
                    <>
                      <label htmlFor={f} className="label">{label}</label>
                      {a.type === "TEXT" && (
                        <>
                          <input id={f} name={f} defaultValue={v?.value ?? ""} maxLength={ATTRIBUTE_LIMITS.textMax} className="input" />
                          <details className="mt-1 text-xs">
                            <summary className="cursor-pointer text-ink-soft">Tamil / Hindi (optional)</summary>
                            <div className="mt-2 grid gap-2 sm:grid-cols-2">
                              <input name={`${f}_ta`} defaultValue={v?.valueTa ?? ""} maxLength={ATTRIBUTE_LIMITS.textMax} aria-label={`${a.name} in Tamil`} placeholder="தமிழ்" className="input" />
                              <input name={`${f}_hi`} defaultValue={v?.valueHi ?? ""} maxLength={ATTRIBUTE_LIMITS.textMax} aria-label={`${a.name} in Hindi`} placeholder="हिन्दी" className="input" />
                            </div>
                          </details>
                        </>
                      )}
                      {a.type === "NUMBER" && (
                        <div className="flex items-center gap-2">
                          <input id={f} name={f} type="number" min={0} step="any" defaultValue={v?.value ?? ""} className="input tnum" />
                          {a.unit && <span className="text-sm text-ink-soft">{a.unit}</span>}
                        </div>
                      )}
                      {a.type === "YES_NO" && (
                        <select id={f} name={f} defaultValue={v?.value ?? ""} className="input">
                          <option value="">Not set</option>
                          <option value="yes">Yes</option>
                          <option value="no">No</option>
                        </select>
                      )}
                      {a.type === "CHOICE" && (
                        <select id={f} name={f} defaultValue={v?.value ?? ""} className="input">
                          <option value="">Not set</option>
                          {parseOptions(a.options).map((o) => <option key={o.code} value={o.code}>{o.en}</option>)}
                        </select>
                      )}
                      {note}
                    </>
                  )}
                </div>
              );
            })}
          </div>
          <button className="btn-ghost justify-self-start">Save product details</button>
        </ActionForm>
      )}
    </section>
  );
}
