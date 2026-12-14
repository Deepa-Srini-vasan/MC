"use client";

import { useServerForm } from "@/components/useServerForm";
import { adjustCustomerPoints, saveAdminNote, setCustomerBlocked, updateCustomerProfile } from "../../../customerActions";

type State = { error?: string; ok?: string } | undefined;

function Msg({ state }: { state?: State }) {
  if (state?.error) return <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{state.error}</p>;
  if (state?.ok) return <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-leaf-800" role="status">{state.ok}</p>;
  return null;
}

export function ProfileForm({ id, name, email }: { id: string; name: string; email: string }) {
  const [state, onSubmit, pending] = useServerForm(updateCustomerProfile);
  return (
    <form onSubmit={onSubmit} className="grid gap-3">
      <input type="hidden" name="id" value={id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="c-name" className="label">Name</label><input id="c-name" name="name" defaultValue={name} className="input" required minLength={2} maxLength={80} /></div>
        <div><label htmlFor="c-email" className="label">Email (optional)</label><input id="c-email" name="email" type="email" defaultValue={email} className="input" maxLength={120} /></div>
      </div>
      <Msg state={state} />
      <button className="btn-ghost justify-self-start py-1.5" disabled={pending}>{pending ? "Saving…" : "Save details"}</button>
    </form>
  );
}

export function NoteForm({ id, note }: { id: string; note: string }) {
  const [state, onSubmit, pending] = useServerForm(saveAdminNote);
  return (
    <form onSubmit={onSubmit} className="grid gap-2">
      <input type="hidden" name="id" value={id} />
      <label htmlFor="c-note" className="label">Staff note <span className="font-normal text-ink-faint">(never shown to the customer)</span></label>
      <textarea id="c-note" name="adminNote" defaultValue={note} rows={4} maxLength={2000} className="input" placeholder="e.g. Prefers calls after 6 pm. Allergic to peanuts." />
      <Msg state={state} />
      <button className="btn-ghost justify-self-start py-1.5" disabled={pending}>{pending ? "Saving…" : "Save note"}</button>
    </form>
  );
}

export function BlockForm({ id, blocked }: { id: string; blocked: boolean }) {
  const [state, onSubmit, pending] = useServerForm(setCustomerBlocked);
  return (
    <form onSubmit={onSubmit} className="grid gap-2" key={String(blocked)}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="block" value={blocked ? "0" : "1"} />
      {blocked ? (
        <p className="text-sm text-ink-soft">Unblocking lets them log in and order again.</p>
      ) : (
        <>
          <p className="text-sm text-ink-soft">A blocked customer can&apos;t log in or place new orders. Existing orders are not changed.</p>
          <label htmlFor="c-reason" className="label">Reason (required)</label>
          <input id="c-reason" name="reason" className="input" required minLength={5} maxLength={300} placeholder="e.g. Repeated COD refusals" />
        </>
      )}
      <Msg state={state} />
      <button className={`justify-self-start py-1.5 ${blocked ? "btn-primary" : "btn-ghost text-red-700"}`} disabled={pending}>
        {pending ? "Saving…" : blocked ? "Unblock customer" : "Block customer"}
      </button>
    </form>
  );
}

export function PointsForm({ id }: { id: string }) {
  const [state, onSubmit, pending] = useServerForm(adjustCustomerPoints);
  return (
    <form onSubmit={onSubmit} className="grid gap-2" key={state?.ok}>
      <input type="hidden" name="id" value={id} />
      <div className="grid gap-2 sm:grid-cols-[8rem_1fr_auto] sm:items-end">
        <div><label htmlFor="p-pts" className="label">Points</label><input id="p-pts" name="points" type="number" step={1} className="input tnum" placeholder="50 or -20" required /></div>
        <div><label htmlFor="p-note" className="label">Reason</label><input id="p-note" name="note" className="input" maxLength={200} placeholder="e.g. Goodwill for late delivery" required /></div>
        <button className="btn-ghost" disabled={pending}>{pending ? "Saving…" : "Adjust points"}</button>
      </div>
      <Msg state={state} />
    </form>
  );
}
