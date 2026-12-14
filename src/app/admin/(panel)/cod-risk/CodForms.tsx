"use client";

import { useServerForm } from "@/components/useServerForm";
import { setCustomerCod } from "../../codActions";

type State = { error?: string; ok?: string } | undefined;

function Msg({ state }: { state?: State }) {
  if (state?.error) return <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{state.error}</p>;
  if (state?.ok) return <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-leaf-800" role="status">{state.ok}</p>;
  return null;
}

/** Turn cash on delivery off (reason required) or back on for a customer. */
export function CodToggleForm({ id, codDisabled, compact }: { id: string; codDisabled: boolean; compact?: boolean }) {
  const [state, onSubmit, pending] = useServerForm(setCustomerCod);
  const rid = `cod-reason-${id}`;
  return (
    <form onSubmit={onSubmit} className="grid gap-2" key={String(codDisabled)}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="enable" value={codDisabled ? "1" : "0"} />
      {!codDisabled && (
        <>
          {!compact && <p className="text-sm text-ink-soft">The customer can still order and pay online. At checkout they see a kind note that COD isn&apos;t available for their order.</p>}
          <label htmlFor={rid} className="label">Reason (staff only)</label>
          <input id={rid} name="reason" className="input" required minLength={5} maxLength={300} placeholder="e.g. Refused 2 COD parcels" />
        </>
      )}
      <Msg state={state} />
      <button className={`justify-self-start py-1.5 ${codDisabled ? "btn-primary" : "btn-ghost text-red-700"}`} disabled={pending}>
        {pending ? "Saving…" : codDisabled ? "Turn COD back on" : "Turn COD off"}
      </button>
    </form>
  );
}
