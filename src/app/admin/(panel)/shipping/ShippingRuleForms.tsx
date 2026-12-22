"use client";

import { useState } from "react";
import { useServerForm } from "@/components/useServerForm";
import { INDIAN_STATES } from "@/lib/core/indianStates";
import { deleteShippingRule, saveShippingRule } from "../../shippingRuleActions";
import { Msg } from "./ShippingForms";

export type RuleRow = { id: string; name: string; kind: string; matches: string; feePaise: number; freeAbovePaise: number | null; codOff: boolean; noDelivery: boolean; active: boolean; expressFeePaise: number | null; expressEtaDays: number | null };

const rs = (p: number | null) => (p === null ? "" : String(p / 100));

/** Add or edit one location-based shipping rule. */
export function ShippingRuleForm({ rule, defaultFeePaise }: { rule?: RuleRow; defaultFeePaise: number }) {
  const [state, onSubmit, pending] = useServerForm(saveShippingRule);
  const [kind, setKind] = useState(rule?.kind ?? "PINCODE");
  const id = rule?.id ?? "new";
  const chosen = new Set(rule?.kind === "STATE" ? rule.matches.split("\n") : []);
  return (
    <form onSubmit={onSubmit} className="grid gap-3" key={rule ? undefined : state?.ok}>
      {rule && <input type="hidden" name="id" value={rule.id} />}
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
        <div>
          <label htmlFor={`${id}-name`} className="label">Name (staff only)</label>
          <input id={`${id}-name`} name="name" defaultValue={rule?.name} maxLength={60} className="input" placeholder="North-east" required />
        </div>
        <div>
          <label htmlFor={`${id}-fee`} className="label">Delivery fee (₹)</label>
          <input id={`${id}-fee`} name="fee" type="number" min={0} max={1000} step="1" defaultValue={rule ? rs(rule.feePaise) : rs(defaultFeePaise)} className="input tnum" required />
        </div>
        <div>
          <label htmlFor={`${id}-free`} className="label">Free delivery from (₹)</label>
          <input id={`${id}-free`} name="freeAbove" type="number" min={0} step="1" defaultValue={rs(rule?.freeAbovePaise ?? null)} className="input tnum" placeholder="Usual" aria-describedby={`${id}-free-hint`} />
          <span id={`${id}-free-hint`} className="text-xs text-ink-faint">Empty = the usual value. 0 = always free.</span>
        </div>
      </div>
      <fieldset className="grid gap-2">
        <legend className="label">Applies to</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="radio" name="kind" value="PINCODE" checked={kind === "PINCODE"} onChange={() => setKind("PINCODE")} className="accent-leaf-700" />Pincodes</label>
          <label className="flex items-center gap-2"><input type="radio" name="kind" value="STATE" checked={kind === "STATE"} onChange={() => setKind("STATE")} className="accent-leaf-700" />States</label>
        </div>
        {kind === "PINCODE" ? (
          <div>
            <label htmlFor={`${id}-pins`} className="sr-only">Pincodes or pincode starts</label>
            <textarea id={`${id}-pins`} name="pincodes" rows={3} defaultValue={rule?.kind === "PINCODE" ? rule.matches : ""} className="input tnum" placeholder={"79, 78\n682001"} aria-describedby={`${id}-pins-hint`} />
            <span id={`${id}-pins-hint`} className="text-xs text-ink-faint">Whole pincodes or their first digits, separated by commas or new lines. “79” covers every pincode starting with 79. A longer match beats a shorter one, and any pincode rule beats a state rule.</span>
          </div>
        ) : (
          <div className="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto rounded-lg border border-line p-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {INDIAN_STATES.map((s) => (
              <label key={s} className="flex items-center gap-2"><input type="checkbox" name="states" value={s} defaultChecked={chosen.has(s)} className="accent-leaf-700" />{s}</label>
            ))}
          </div>
        )}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_2fr]">
        <div>
          <label htmlFor={`${id}-xfee`} className="label">Express fee (₹)</label>
          <input id={`${id}-xfee`} name="expressFee" type="number" min={0} max={1000} step="1" defaultValue={rs(rule?.expressFeePaise ?? null)} className="input tnum" placeholder="No express" aria-describedby={`${id}-x-hint`} />
        </div>
        <div>
          <label htmlFor={`${id}-xdays`} className="label">Express days</label>
          <input id={`${id}-xdays`} name="expressDays" type="number" min={1} max={10} step="1" defaultValue={rule?.expressEtaDays ?? ""} className="input tnum" placeholder="e.g. 1" />
        </div>
        <p id={`${id}-x-hint`} className="self-end text-xs text-ink-faint">Offer express delivery in these places (e.g. Chennai, Coimbatore pincodes) for this extra fee on top of the usual delivery charge. Empty = no express. Book these parcels on the courier&rsquo;s express service.</p>
      </div>
      <div className="flex flex-wrap gap-5 text-sm">
        <label className="flex items-center gap-2 font-semibold"><input type="checkbox" name="codOff" defaultChecked={rule?.codOff} className="h-4 w-4 accent-leaf-700" />No cash on delivery here</label>
        <label className="flex items-center gap-2 font-semibold text-red-800"><input type="checkbox" name="noDelivery" defaultChecked={rule?.noDelivery} className="h-4 w-4 accent-red-700" />We don&rsquo;t deliver here (checkout refuses these pincodes)</label>
        <label className="flex items-center gap-2 font-semibold"><input type="checkbox" name="active" defaultChecked={rule?.active ?? true} className="h-4 w-4 accent-leaf-700" />Active</label>
      </div>
      <Msg state={state} />
      <button className="btn-primary justify-self-start" disabled={pending}>{pending ? "Saving…" : rule ? "Save rule" : "Add rule"}</button>
    </form>
  );
}

export function DeleteRuleButton({ id, name }: { id: string; name: string }) {
  const [state, onSubmit, pending] = useServerForm(deleteShippingRule);
  return (
    <form onSubmit={(e) => { if (!confirm(`Delete the rule “${name}”? Carts and new orders go back to the usual fee for these places.`)) { e.preventDefault(); return; } onSubmit(e); }} className="grid gap-1">
      <input type="hidden" name="id" value={id} />
      <button className="btn-ghost px-3 py-1.5 text-sm text-red-700" disabled={pending}>{pending ? "Deleting…" : "Delete"}</button>
      <Msg state={state} />
    </form>
  );
}
