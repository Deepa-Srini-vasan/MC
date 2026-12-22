"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { savePurchaseOrder } from "../../purchasingActions";
import { ActionForm } from "../suppliers/ActionForm";

type VariantOption = { id: string; product: string; label: string; sku: string; hsnCode: string; gstRatePct: number; lastCostPaise: number | null; casePack: number };
type Suggestion = { variantId: string; stock: number; lowStockAt: number; onOrder: number; qty: number };
type SupplierOption = { id: string; name: string; state: string | null; paymentDays: number };
export type EditorLine = { variantId: string | null; description: string; unit: string; qty: string; unitCost: string; gstRatePct: number; hsnCode: string };
type Line = EditorLine & { key: number };

const GST_RATES = [0, 5, 12, 18, 28];
const UNITS = ["units", "kg", "g", "litre", "rolls", "boxes", "bags", "pieces"];

/* Same integer maths as src/lib/inventory/purchasing.ts (kept here because that file reads the database). */
function toPaise(raw: string): number | null {
  const s = raw.replace(/[,₹\s]/g, "");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return null;
  const [r, p = ""] = s.split(".");
  return Number(r) * 100 + Number((p + "00").slice(0, 2));
}
const lineAmt = (qty: number, cost: number, gst: number) => {
  const taxable = qty * cost;
  const tax = Math.round((taxable * gst) / 100);
  return { taxable, tax, total: taxable + tax };
};
const r2 = (p: number) => "₹" + (p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

let nextKey = 1;

export function POEditor({
  id, suppliers, variants, suggestions, homeState, initial,
}: {
  id?: string;
  suppliers: SupplierOption[];
  variants: VariantOption[];
  suggestions: Suggestion[];
  homeState: string;
  initial: { supplierId: string; expectedAt: string; notes: string; freight: string; lines: EditorLine[] };
}) {
  const [supplierId, setSupplierId] = useState(initial.supplierId);
  const [freight, setFreight] = useState(initial.freight);
  const [lines, setLines] = useState<Line[]>(() => initial.lines.map((l) => ({ ...l, key: nextKey++ })));
  const [msg, setMsg] = useState("");
  const vById = useMemo(() => new Map(variants.map((v) => [v.id, v])), [variants]);
  const byProduct = useMemo(() => {
    const m = new Map<string, VariantOption[]>();
    for (const v of variants) m.set(v.product, [...(m.get(v.product) ?? []), v]);
    return [...m.entries()];
  }, [variants]);
  const supplier = suppliers.find((s) => s.id === supplierId);
  const intra = !!supplier?.state && supplier.state.toLowerCase() === homeState.toLowerCase();

  const packLine = (v: VariantOption, qty = ""): Line => ({
    key: nextKey++, variantId: v.id, description: "", unit: "units", qty, unitCost: v.lastCostPaise != null ? (v.lastCostPaise / 100).toFixed(2) : "", gstRatePct: v.gstRatePct, hsnCode: v.hsnCode,
  });
  const update = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const remove = (key: number) => setLines((ls) => ls.filter((l) => l.key !== key));
  const choosePack = (key: number, variantId: string) => {
    const v = vById.get(variantId);
    if (!v) return;
    setLines((ls) => ls.map((l) => (l.key === key ? { ...packLine(v, l.qty), key } : l)));
  };
  const addSuggestions = () => {
    const have = new Set(lines.map((l) => l.variantId).filter(Boolean));
    const add = suggestions.filter((s) => !have.has(s.variantId) && vById.has(s.variantId)).map((s) => packLine(vById.get(s.variantId)!, String(s.qty)));
    setLines((ls) => [...ls.filter((l) => l.variantId || l.description || l.qty), ...add]);
    setMsg(add.length ? `Added ${add.length} pack${add.length === 1 ? "" : "s"} that are at or below their low-stock level.` : suggestions.length ? "Every low-stock pack is already on this order." : "No packs are low on stock (counting what's already on order).");
  };

  const totals = useMemo(() => {
    let sub = 0, tax = 0;
    for (const l of lines) {
      const q = Number(l.qty), c = toPaise(l.unitCost);
      if (Number.isInteger(q) && q > 0 && c != null) {
        const a = lineAmt(q, c, l.gstRatePct);
        sub += a.taxable;
        tax += a.tax;
      }
    }
    const fr = toPaise(freight || "0") ?? 0;
    return { sub, tax, fr, total: sub + tax + fr };
  }, [lines, freight]);

  const payload = JSON.stringify(lines.map((l) => (l.variantId !== null
    ? { variantId: l.variantId, qty: l.qty, unitCost: l.unitCost, gstRatePct: l.gstRatePct, hsnCode: l.hsnCode }
    : { variantId: null, description: l.description, unit: l.unit, qty: l.qty, unitCost: l.unitCost, gstRatePct: l.gstRatePct, hsnCode: l.hsnCode })));

  return (
    <ActionForm action={savePurchaseOrder} submitLabel={id ? "Save draft" : "Create draft PO"} className="grid gap-5">
      {id && <input type="hidden" name="id" value={id} />}
      <input type="hidden" name="lines" value={payload} />
      <section className="card grid gap-4 p-5 sm:grid-cols-3" aria-label="Supplier and delivery">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="po-sup">Supplier</label>
          <select id="po-sup" name="supplierId" className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)} required>
            <option value="">Choose a supplier…</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}{s.state ? ` · ${s.state}` : ""}</option>)}
          </select>
          {supplier && (
            <p className="mt-1 text-xs text-ink-soft">
              {intra ? "Same state: GST is charged as CGST + SGST." : supplier.state ? "Other state: GST is charged as IGST." : "State not set on this supplier, so IGST is assumed."}
              {" "}{supplier.paymentDays ? `${supplier.paymentDays} days credit.` : "Pay on delivery."}
            </p>
          )}
        </div>
        <div>
          <label className="label" htmlFor="po-exp">Expected delivery</label>
          <input id="po-exp" name="expectedAt" type="date" defaultValue={initial.expectedAt} className="input" />
        </div>
      </section>

      <section className="card overflow-hidden" aria-labelledby="lines-h">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
          <h2 id="lines-h" className="font-bold">Lines</h2>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-ghost px-4 py-2" onClick={addSuggestions}>Suggest reorder{suggestions.length ? ` (${suggestions.length})` : ""}</button>
            <button type="button" className="btn-ghost px-4 py-2" onClick={() => setLines((ls) => [...ls, { key: nextKey++, variantId: "", description: "", unit: "units", qty: "", unitCost: "", gstRatePct: 12, hsnCode: "" }])}>+ Pack size</button>
            <button type="button" className="btn-ghost px-4 py-2" onClick={() => setLines((ls) => [...ls, { key: nextKey++, variantId: null, description: "", unit: "kg", qty: "", unitCost: "", gstRatePct: 5, hsnCode: "" }])}>+ Material / other</button>
          </div>
        </div>
        {msg && <p role="status" className="border-b border-line bg-leaf-50 px-5 py-2 text-sm text-leaf-800">{msg}</p>}
        <div className="divide-y divide-line">
          {lines.length === 0 && <p className="px-5 py-6 text-center text-sm text-ink-soft">No lines yet. Add a pack size, a material, or use “Suggest reorder”.</p>}
          {lines.map((l, n) => {
            const q = Number(l.qty), c = toPaise(l.unitCost);
            const a = Number.isInteger(q) && q > 0 && c != null ? lineAmt(q, c, l.gstRatePct) : null;
            const v = l.variantId ? vById.get(l.variantId) : undefined;
            const sug = v ? suggestions.find((s) => s.variantId === v.id) : undefined;
            const isPack = l.variantId !== null;
            const p = `ln-${l.key}`;
            return (
              <fieldset key={l.key} className="grid gap-3 px-5 py-4 sm:grid-cols-12 sm:items-end">
                <legend className="sr-only">Line {n + 1}</legend>
                <div className="sm:col-span-4">
                  {isPack ? (
                    <>
                      <label className="label" htmlFor={`${p}-v`}>Line {n + 1} · pack size</label>
                      <select id={`${p}-v`} className="input" value={l.variantId ?? ""} onChange={(e) => choosePack(l.key, e.target.value)} required>
                        <option value="">Choose…</option>
                        {byProduct.map(([prod, vs]) => (
                          <optgroup key={prod} label={prod}>{vs.map((o) => <option key={o.id} value={o.id}>{o.label} · {o.sku}</option>)}</optgroup>
                        ))}
                      </select>
                      {v && (
                        <p className="mt-1 text-xs text-ink-faint">
                          {v.lastCostPaise != null ? `Last cost ${r2(v.lastCostPaise)}` : "No cost on record"} · case of {v.casePack}
                          {sug ? ` · ${sug.stock} in stock, alert at ${sug.lowStockAt}${sug.onOrder ? `, ${sug.onOrder} on order` : ""}` : ""}
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <label className="label" htmlFor={`${p}-d`}>Line {n + 1} · material / item</label>
                      <input id={`${p}-d`} className="input" value={l.description} onChange={(e) => update(l.key, { description: e.target.value })} maxLength={160} placeholder="e.g. Ragi flour, 25 kg bags" required />
                    </>
                  )}
                </div>
                <div className="grid grid-cols-[1fr_auto] gap-2 sm:col-span-2">
                  <div>
                    <label className="label" htmlFor={`${p}-q`}>Qty</label>
                    <input id={`${p}-q`} type="number" min={1} step={1} inputMode="numeric" className="input tnum" value={l.qty} onChange={(e) => update(l.key, { qty: e.target.value })} required />
                  </div>
                  {!isPack && (
                    <div>
                      <label className="label" htmlFor={`${p}-u`}>Unit</label>
                      <select id={`${p}-u`} className="input" value={l.unit} onChange={(e) => update(l.key, { unit: e.target.value })}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select>
                    </div>
                  )}
                </div>
                <div className="sm:col-span-2">
                  <label className="label" htmlFor={`${p}-c`}>Rate ₹ ex-GST</label>
                  <input id={`${p}-c`} inputMode="decimal" className="input tnum" value={l.unitCost} onChange={(e) => update(l.key, { unitCost: e.target.value })} placeholder="0.00" required />
                </div>
                <div className="grid grid-cols-2 gap-2 sm:col-span-2">
                  <div>
                    <label className="label" htmlFor={`${p}-g`}>GST %</label>
                    <select id={`${p}-g`} className="input" value={l.gstRatePct} onChange={(e) => update(l.key, { gstRatePct: Number(e.target.value) })}>{GST_RATES.map((g) => <option key={g} value={g}>{g}</option>)}</select>
                  </div>
                  <div>
                    <label className="label" htmlFor={`${p}-h`}>HSN</label>
                    <input id={`${p}-h`} inputMode="numeric" maxLength={8} className="input tnum" value={l.hsnCode} onChange={(e) => update(l.key, { hsnCode: e.target.value })} />
                  </div>
                </div>
                <div className="flex items-end justify-between gap-2 sm:col-span-2 sm:justify-end">
                  <p className="tnum text-right text-sm">
                    <span className="block font-semibold">{a ? r2(a.total) : "—"}</span>
                    <span className="text-xs text-ink-faint">{a ? `incl. ${r2(a.tax)} GST` : ""}</span>
                  </p>
                  <button type="button" onClick={() => remove(l.key)} className="rounded-full px-2 py-1 text-xs font-semibold text-red-700 underline" aria-label={`Remove line ${n + 1}`}>Remove</button>
                </div>
              </fieldset>
            );
          })}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <section className="card grid content-start gap-3 p-5" aria-label="Notes">
          <label className="label" htmlFor="po-notes">Notes for the supplier</label>
          <textarea id="po-notes" name="notes" rows={4} maxLength={1000} defaultValue={initial.notes} className="input" placeholder="Packing, labelling, delivery timings…" />
        </section>
        <section className="card grid content-start gap-2 p-5 text-sm" aria-labelledby="tot-h">
          <h2 id="tot-h" className="font-bold">Totals</h2>
          <dl className="tnum grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
            <dt>Taxable value</dt><dd className="text-right">{r2(totals.sub)}</dd>
            {intra ? (
              <><dt>CGST</dt><dd className="text-right">{r2(Math.floor(totals.tax / 2))}</dd><dt>SGST</dt><dd className="text-right">{r2(totals.tax - Math.floor(totals.tax / 2))}</dd></>
            ) : (
              <><dt>IGST</dt><dd className="text-right">{r2(totals.tax)}</dd></>
            )}
            <dt><label htmlFor="po-fr">Freight ₹</label></dt>
            <dd><input id="po-fr" name="freight" inputMode="decimal" className="input tnum w-28 py-1 text-right" value={freight} onChange={(e) => setFreight(e.target.value)} placeholder="0.00" /></dd>
            <dt className="border-t border-line pt-2 text-base font-bold">Total</dt><dd className="border-t border-line pt-2 text-right text-base font-bold">{r2(totals.total)}</dd>
          </dl>
          <p className="text-xs text-ink-faint">The PO stays a draft (editable) until you mark it sent.</p>
          <Link href={id ? `/admin/purchase-orders/${id}` : "/admin/purchase-orders"} className="text-sm text-ink-soft underline">Cancel</Link>
        </section>
      </div>
    </ActionForm>
  );
}
