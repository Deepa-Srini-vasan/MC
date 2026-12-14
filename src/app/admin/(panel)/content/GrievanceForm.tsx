"use client";

import { useServerForm } from "@/components/useServerForm";
import { saveGrievanceOfficer } from "../../setupActions";

type Values = { name: string; designation: string; email: string; phone: string; address: string; hours: string };

export function GrievanceForm({ values }: { values: Values }) {
  const [state, onSubmit, pending] = useServerForm(saveGrievanceOfficer);
  return (
    <form onSubmit={onSubmit} method="post" className="card grid gap-4 p-5" id="grievance">
      <h2 className="font-bold">Grievance officer</h2>
      <p className="-mt-2 text-sm text-ink-soft">
        The person customers can write to about their personal data or a complaint. Shown on the privacy policy, the privacy request page and in the footer. Check with your lawyer what details must be shown.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="g-name" className="label">Name</label><input id="g-name" name="name" defaultValue={values.name} className="input" maxLength={80} /></div>
        <div><label htmlFor="g-desig" className="label">Designation</label><input id="g-desig" name="designation" defaultValue={values.designation} className="input" maxLength={80} placeholder="Grievance Officer" /></div>
        <div><label htmlFor="g-email" className="label">Email</label><input id="g-email" name="email" type="email" defaultValue={values.email} className="input" maxLength={120} placeholder="grievance@milletsclub.in" /></div>
        <div><label htmlFor="g-phone" className="label">Phone</label><input id="g-phone" name="phone" defaultValue={values.phone} className="input tnum" inputMode="tel" maxLength={20} /></div>
        <div className="sm:col-span-2"><label htmlFor="g-addr" className="label">Postal address</label><input id="g-addr" name="address" defaultValue={values.address} className="input" maxLength={200} /></div>
        <div><label htmlFor="g-hours" className="label">Hours (optional)</label><input id="g-hours" name="hours" defaultValue={values.hours} className="input" maxLength={80} placeholder="Mon–Fri, 10 am – 5 pm" /></div>
      </div>
      {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{state.error}</p>}
      {state?.ok && <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-leaf-800" role="status">{state.ok}</p>}
      <button className="btn-primary justify-self-start" disabled={pending}>{pending ? "Saving…" : "Save grievance officer"}</button>
    </form>
  );
}
