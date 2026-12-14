"use client";

import { useServerForm } from "@/components/useServerForm";
import type { CampaignResult } from "../../campaignActions";

/** A one-button form for a broadcast action, with an optional confirm and an inline result. */
export function CampaignButton({ action, id, label, confirm, className = "btn-ghost" }: {
  action: (prev: CampaignResult, fd: FormData) => Promise<CampaignResult>;
  id: string;
  label: string;
  confirm?: string;
  className?: string;
}) {
  const [state, onSubmit, pending] = useServerForm(action);
  return (
    <form
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) return e.preventDefault();
        onSubmit(e);
      }}
      className="grid gap-1"
      aria-busy={pending}
    >
      <input type="hidden" name="id" value={id} />
      <button className={className} disabled={pending}>{pending ? "Working…" : label}</button>
      {state?.error && <p role="alert" className="max-w-xs text-xs text-red-700">{state.error}</p>}
      {!state?.error && state?.message && <p role="status" className="max-w-xs text-xs text-leaf-700">{state.message}</p>}
    </form>
  );
}
