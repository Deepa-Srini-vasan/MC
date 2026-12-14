"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useServerForm } from "@/components/useServerForm";
import { createAffiliate, updateAffiliate } from "../../affiliateActions";

export type AffiliateValues = {
  id?: string; name: string; handle: string; phone: string; email: string; code: string; commissionPct: number;
  discountType: "PERCENT" | "FLAT"; discountValue: number; minOrder: number; maxDiscount: string;
  payoutDetails: string; notes: string; isActive: boolean;
};

export const NEW_AFFILIATE: AffiliateValues = {
  name: "", handle: "", phone: "", email: "", code: "", commissionPct: 10, discountType: "PERCENT", discountValue: 10, minOrder: 0, maxDiscount: "",
  payoutDetails: "", notes: "", isActive: true,
};

/** Add or edit a partner. The code can't change after it's created (people have already shared it). */
export function AffiliateForm({ initial, readOnly }: { initial: AffiliateValues; readOnly?: boolean }) {
  const router = useRouter();
  const editing = !!initial.id;
  const [state, onSubmit, pending] = useServerForm(editing ? updateAffiliate : createAffiliate);
  const [type, setType] = useState(initial.discountType);
  useEffect(() => { if (!editing && state?.ok && state.id) router.push(`/admin/affiliates/${state.id}`); }, [state, editing, router]);
  const k = initial.id ?? "new";
  const f = (name: keyof AffiliateValues, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
    <div>
      <label htmlFor={`af-${name}-${k}`} className="label">{label}</label>
      <input id={`af-${name}-${k}`} name={name} defaultValue={String(initial[name] ?? "")} className="input" {...props} />
      {hint && <p className="mt-1 text-xs text-ink-soft">{hint}</p>}
    </div>
  );
  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      {editing && <input type="hidden" name="id" value={initial.id} />}
      <fieldset disabled={readOnly || pending} className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {f("name", "Name", { required: true, maxLength: 80 })}
          {f("handle", "Handle (optional)", { maxLength: 80, placeholder: "@priyacooks" })}
          {f("phone", "Mobile (optional)", { inputMode: "numeric", maxLength: 14 }, "Their own orders with the code aren't counted.")}
          {f("email", "Email (optional)", { type: "email", maxLength: 120 })}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {editing
            ? <div><p className="label">Code</p><p className="input bg-paper font-bold tracking-wide">{initial.code}</p><p className="mt-1 text-xs text-ink-soft">Can&apos;t be changed once shared.</p></div>
            : f("code", "Code they share", { required: true, maxLength: 20, pattern: "[A-Za-z0-9]{4,20}", placeholder: "PRIYA10", className: "input uppercase" }, "4–20 letters or numbers.")}
          {f("commissionPct", "Their commission (%)", { type: "number", min: 0, max: 50, step: 0.5, required: true }, "Of the goods value after discounts, excluding delivery and fees.")}
          <div>
            <label htmlFor={`af-dt-${k}`} className="label">Customer&apos;s discount</label>
            <div className="flex gap-2">
              <select id={`af-dt-${k}`} name="discountType" value={type} onChange={(e) => setType(e.target.value as "PERCENT" | "FLAT")} className="input w-24">
                <option value="PERCENT">%</option>
                <option value="FLAT">₹</option>
              </select>
              <input aria-label="Discount amount" name="discountValue" type="number" min={1} step={type === "PERCENT" ? 1 : 0.01} defaultValue={initial.discountValue} required className="input min-w-0 flex-1" />
            </div>
          </div>
          {f("minOrder", "Minimum order (₹)", { type: "number", min: 0, step: 1 })}
          {type === "PERCENT" && f("maxDiscount", "Max discount (₹, optional)", { type: "number", min: 1, step: 1 })}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {f("payoutDetails", "Payout details (optional)", { maxLength: 300, placeholder: "UPI id or bank account" }, "Only staff see this.")}
          {f("notes", "Notes (optional)", { maxLength: 1000 })}
        </div>
        {editing && (
          <label className="flex items-center gap-2 text-sm font-bold">
            <input type="checkbox" name="isActive" defaultChecked={initial.isActive} className="h-5 w-5" /> Active (turning off also stops the code giving a discount)
          </label>
        )}
      </fieldset>
      {state?.error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>}
      {!state?.error && state?.message && <p role="status" className="rounded-xl bg-leaf-50 px-3 py-2 text-sm text-leaf-800">{state.message}</p>}
      {!readOnly && <button className="btn-primary justify-self-start disabled:opacity-50" disabled={pending}>{pending ? "Saving…" : editing ? "Save" : "Add partner"}</button>}
    </form>
  );
}
