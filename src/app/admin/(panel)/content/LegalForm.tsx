"use client";

import { useServerForm } from "@/components/useServerForm";
import { saveStoreLegal } from "../../setupActions";

type Values = { gstin: string; fssai: string; bankAccountName: string; bankAccount: string; bankIfsc: string; bankName: string };

export function LegalForm({ values, gstinFromEnv }: { values: Values; gstinFromEnv: boolean }) {
  const [state, onSubmit, pending] = useServerForm(saveStoreLegal);
  return (
    <form onSubmit={onSubmit} method="post" className="card grid gap-4 p-5" id="legal">
      <h2 className="font-bold">Legal & bank details</h2>
      <p className="-mt-2 text-sm text-ink-soft">
        Printed on tax invoices and credit notes, in the footer and on product pages (FSSAI), and shown to business buyers who pay by bank transfer. Until they are filled in, customers see “[to be added]”.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="l-gstin" className="label">GSTIN</label>
          <input id="l-gstin" name="gstin" defaultValue={values.gstin} className="input font-mono uppercase" maxLength={15} placeholder="33ABCDE1234F1Z5" autoComplete="off" />
          {gstinFromEnv && <p className="mt-1 text-xs text-ink-soft">Currently taken from the STORE_GSTIN server setting. Saving here overrides it.</p>}
        </div>
        <div>
          <label htmlFor="l-fssai" className="label">FSSAI licence number</label>
          <input id="l-fssai" name="fssai" defaultValue={values.fssai} className="input font-mono tnum" inputMode="numeric" maxLength={14} placeholder="14 digits" autoComplete="off" />
        </div>
      </div>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-1 text-sm font-semibold">Bank account for transfers (B2B)</legend>
        <div className="sm:col-span-2"><label htmlFor="l-bname" className="label">Account name</label><input id="l-bname" name="bankAccountName" defaultValue={values.bankAccountName} className="input" maxLength={120} placeholder="MM Nutri Foodzee Pvt Ltd" /></div>
        <div><label htmlFor="l-acct" className="label">Account number</label><input id="l-acct" name="bankAccount" defaultValue={values.bankAccount} className="input font-mono tnum" inputMode="numeric" maxLength={18} autoComplete="off" /></div>
        <div><label htmlFor="l-ifsc" className="label">IFSC</label><input id="l-ifsc" name="bankIfsc" defaultValue={values.bankIfsc} className="input font-mono uppercase" maxLength={11} placeholder="SBIN0001234" autoComplete="off" /></div>
        <div className="sm:col-span-2"><label htmlFor="l-bank" className="label">Bank and branch</label><input id="l-bank" name="bankName" defaultValue={values.bankName} className="input" maxLength={120} placeholder="State Bank of India, Tiruchengode" /></div>
      </fieldset>
      {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{state.error}</p>}
      {state?.ok && <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-leaf-800" role="status">{state.ok}</p>}
      <button className="btn-primary justify-self-start" disabled={pending}>{pending ? "Saving…" : "Save legal & bank details"}</button>
    </form>
  );
}
