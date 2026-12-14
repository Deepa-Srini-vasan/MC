"use client";

import Link from "next/link";
import { saveSupplier } from "../../purchasingActions";
import { ActionForm } from "./ActionForm";

export type SupplierFormValues = {
  id?: string; name?: string; contactName?: string | null; phone?: string | null; email?: string | null; gstin?: string | null;
  line1?: string | null; city?: string | null; state?: string | null; pincode?: string | null; paymentDays?: number;
  bankDetails?: string | null; notes?: string | null;
};

export function SupplierForm({ s, states, canBank }: { s: SupplierFormValues; states: string[]; canBank: boolean }) {
  const f = (k: string) => `sf-${k}`;
  return (
    <ActionForm action={saveSupplier} submitLabel={s.id ? "Save changes" : "Add supplier"} className="card grid gap-4 p-5 sm:grid-cols-2">
      {s.id && <input type="hidden" name="id" value={s.id} />}
      <div className="sm:col-span-2">
        <label className="label" htmlFor={f("name")}>Supplier / business name</label>
        <input id={f("name")} name="name" defaultValue={s.name ?? ""} className="input" required minLength={2} maxLength={120} />
      </div>
      <div>
        <label className="label" htmlFor={f("contactName")}>Contact person</label>
        <input id={f("contactName")} name="contactName" defaultValue={s.contactName ?? ""} className="input" maxLength={80} />
      </div>
      <div>
        <label className="label" htmlFor={f("phone")}>Mobile (WhatsApp)</label>
        <input id={f("phone")} name="phone" defaultValue={s.phone ?? ""} className="input tnum" inputMode="numeric" placeholder="10-digit mobile" aria-describedby={f("phone-h")} />
        <p id={f("phone-h")} className="mt-1 text-xs text-ink-faint">Used to send purchase orders on WhatsApp.</p>
      </div>
      <div>
        <label className="label" htmlFor={f("email")}>Email</label>
        <input id={f("email")} name="email" type="email" defaultValue={s.email ?? ""} className="input" maxLength={120} />
      </div>
      <div>
        <label className="label" htmlFor={f("gstin")}>GSTIN <span className="font-normal">(optional)</span></label>
        <input id={f("gstin")} name="gstin" defaultValue={s.gstin ?? ""} className="input font-mono uppercase" maxLength={15} placeholder="33ABCDE1234F1Z5" aria-describedby={f("gstin-h")} />
        <p id={f("gstin-h")} className="mt-1 text-xs text-ink-faint">Checked for typos. The state is filled from it when left blank.</p>
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor={f("line1")}>Address</label>
        <input id={f("line1")} name="line1" defaultValue={s.line1 ?? ""} className="input" maxLength={200} />
      </div>
      <div>
        <label className="label" htmlFor={f("city")}>City / town</label>
        <input id={f("city")} name="city" defaultValue={s.city ?? ""} className="input" maxLength={80} />
      </div>
      <div className="grid grid-cols-[1fr_8rem] gap-3">
        <div>
          <label className="label" htmlFor={f("state")}>State</label>
          <select id={f("state")} name="state" defaultValue={s.state ?? ""} className="input" aria-describedby={f("state-h")}>
            <option value="">—</option>
            {states.map((st) => <option key={st}>{st}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor={f("pincode")}>PIN code</label>
          <input id={f("pincode")} name="pincode" defaultValue={s.pincode ?? ""} className="input tnum" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} />
        </div>
        <p id={f("state-h")} className="col-span-2 text-xs text-ink-faint">Tamil Nadu suppliers charge CGST + SGST; others charge IGST.</p>
      </div>
      <div>
        <label className="label" htmlFor={f("paymentDays")}>Payment terms (days of credit)</label>
        <input id={f("paymentDays")} name="paymentDays" type="number" min={0} max={365} defaultValue={s.paymentDays ?? 0} className="input tnum" aria-describedby={f("pd-h")} />
        <p id={f("pd-h")} className="mt-1 text-xs text-ink-faint">0 = pay on delivery. Due date = invoice date + these days.</p>
      </div>
      {canBank && (
        <div className="sm:col-span-2">
          <label className="label" htmlFor={f("bankDetails")}>Bank details <span className="font-normal">(admins and managers only)</span></label>
          <textarea id={f("bankDetails")} name="bankDetails" defaultValue={s.bankDetails ?? ""} rows={3} className="input" maxLength={500} placeholder="Account name, bank, account no., IFSC, UPI ID" />
        </div>
      )}
      <div className="sm:col-span-2">
        <label className="label" htmlFor={f("notes")}>Notes</label>
        <textarea id={f("notes")} name="notes" defaultValue={s.notes ?? ""} rows={2} className="input" maxLength={1000} placeholder="What they supply, minimum order, lead time…" />
      </div>
      <div className="flex items-center gap-3 sm:col-span-2">
        <Link href={s.id ? `/admin/suppliers/${s.id}` : "/admin/suppliers"} className="btn-ghost">Cancel</Link>
      </div>
    </ActionForm>
  );
}
