"use client";

import { useServerForm } from "@/components/useServerForm";
import { addRequestNote, closeRequest, deleteCustomerNow, recordRequest } from "../../../privacyActions";

const Msg = ({ s }: { s: { error?: string; ok?: string } | undefined }) => (
  <>
    {s?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{s.error}</p>}
    {s?.ok && <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-leaf-800" role="status">{s.ok}</p>}
  </>
);

export function RequestNoteForm({ id }: { id: string }) {
  const [state, onSubmit, pending] = useServerForm(addRequestNote);
  return (
    <form onSubmit={onSubmit} method="post" className="grid gap-2" key={state?.ok}>
      <input type="hidden" name="id" value={id} />
      <label htmlFor={`n-${id}`} className="label">Staff note (not shown to the customer)</label>
      <textarea id={`n-${id}`} name="note" rows={2} maxLength={1000} required className="input" />
      <Msg s={state} />
      <button className="btn-ghost justify-self-start py-1.5 text-sm" disabled={pending}>Add note</button>
    </form>
  );
}

export function CloseRequestForm({ id, canComplete }: { id: string; canComplete: boolean }) {
  const [state, onSubmit, pending] = useServerForm(closeRequest);
  return (
    <form onSubmit={onSubmit} method="post" className="grid gap-2">
      <input type="hidden" name="id" value={id} />
      <label htmlFor={`m-${id}`} className="label">Message to the customer (WhatsApp, or email for the public form)</label>
      <textarea id={`m-${id}`} name="message" rows={2} maxLength={600} className="input" placeholder="E.g. We've corrected the name on your account. Required when rejecting." />
      <Msg s={state} />
      <div className="flex flex-wrap gap-2">
        {canComplete && <button name="op" value="done" className="btn-primary py-1.5 text-sm" disabled={pending}>Mark done</button>}
        <button name="op" value="reject" className="btn-ghost py-1.5 text-sm text-red-700" disabled={pending}>Reject with reason</button>
      </div>
    </form>
  );
}

export function RecordRequestForm({ userId, types }: { userId?: string; types: [string, string][] }) {
  const [state, onSubmit, pending] = useServerForm(recordRequest);
  return (
    <form onSubmit={onSubmit} method="post" className="grid gap-3" key={state?.ok}>
      {userId && <input type="hidden" name="userId" value={userId} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="rr-type" className="label">Type</label>
          <select id="rr-type" name="type" className="input" required>
            {types.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        {!userId && (
          <>
            <div><label htmlFor="rr-name" className="label">Name</label><input id="rr-name" name="name" maxLength={80} className="input" /></div>
            <div><label htmlFor="rr-phone" className="label">Mobile</label><input id="rr-phone" name="phone" inputMode="tel" maxLength={14} className="input tnum" /></div>
            <div><label htmlFor="rr-email" className="label">Email</label><input id="rr-email" name="email" type="email" maxLength={120} className="input" /></div>
          </>
        )}
      </div>
      <div><label htmlFor="rr-msg" className="label">What did they ask for?</label><textarea id="rr-msg" name="message" rows={2} maxLength={2000} required className="input" /></div>
      <Msg s={state} />
      <button className="btn-ghost justify-self-start py-1.5 text-sm" disabled={pending}>Record request</button>
    </form>
  );
}

export function DeleteNowForm({ userId, walletText }: { userId: string; walletText: string | null }) {
  const [state, onSubmit, pending] = useServerForm(deleteCustomerNow);
  if (state?.ok) return <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-leaf-800" role="status">{state.ok}</p>;
  return (
    <form onSubmit={onSubmit} method="post" className="grid gap-2">
      <input type="hidden" name="userId" value={userId} />
      {walletText && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="waive" className="mt-0.5 h-4 w-4 accent-red-700" />
          <span>The customer has agreed in writing to give up their wallet balance of {walletText}.</span>
        </label>
      )}
      <label htmlFor="del-confirm" className="label">Type DELETE to confirm</label>
      <input id="del-confirm" name="confirmText" autoComplete="off" className="input w-40" required />
      <Msg s={state} />
      <button className="btn-primary justify-self-start bg-red-700 py-1.5 text-sm hover:bg-red-800" disabled={pending}>{pending ? "Deleting…" : "Delete account now"}</button>
    </form>
  );
}
