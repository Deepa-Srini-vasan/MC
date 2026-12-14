"use client";

import { useServerForm } from "@/components/useServerForm";
import { setTwoStepPolicy } from "../../securityActions";

/** Submit button that asks "are you sure?" first. */
export function ConfirmButton({ label, confirm, className = "btn-ghost justify-self-start" }: { label: string; confirm: string; className?: string }) {
  return (
    <button className={className} onClick={(e) => { if (!window.confirm(confirm)) e.preventDefault(); }}>
      {label}
    </button>
  );
}

export function TwoStepPolicyForm({ admins, all, meHas2fa }: { admins: boolean; all: boolean; meHas2fa: boolean }) {
  const [state, onSubmit, pending] = useServerForm(setTwoStepPolicy);
  return (
    <form onSubmit={onSubmit} className="grid gap-3">
      <label className="flex cursor-pointer gap-3 rounded-lg border border-line p-3 text-sm">
        <input type="checkbox" name="admins" defaultChecked={admins} className="mt-0.5 accent-leaf-700" />
        <span><b>Require two-step login for admins</b><span className="block text-xs text-ink-soft">Admins without it are sent to My account to set it up before they can do anything else.</span></span>
      </label>
      <label className="flex cursor-pointer gap-3 rounded-lg border border-line p-3 text-sm">
        <input type="checkbox" name="all" defaultChecked={all} className="mt-0.5 accent-leaf-700" />
        <span><b>Require it for all staff</b><span className="block text-xs text-ink-soft">Everyone with an admin-panel login must use an authenticator app.</span></span>
      </label>
      {!meHas2fa && <p className="text-xs text-grain-700">You haven’t set up two-step login yourself yet. If you require it, you’ll be asked to set it up straight away.</p>}
      <div aria-live="polite">
        {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{state.error}</p>}
        {state?.ok && <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-leaf-800" role="status">{state.ok}</p>}
      </div>
      <button className="btn-primary justify-self-start" disabled={pending}>{pending ? "Saving…" : "Save security rules"}</button>
    </form>
  );
}
