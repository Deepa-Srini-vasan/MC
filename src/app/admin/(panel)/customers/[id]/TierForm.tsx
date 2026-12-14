"use client";

import { useServerForm } from "@/components/useServerForm";
import { recalculateTier } from "../../../loyaltyActions";

/** "Recalculate" button for a customer's loyalty tier. */
export function TierForm({ id }: { id: string }) {
  const [state, onSubmit, pending] = useServerForm(recalculateTier);
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <button className="btn-ghost py-1.5" disabled={pending}>{pending ? "Recalculating…" : "Recalculate"}</button>
      {state?.error && <p className="text-sm text-red-800" role="alert">{state.error}</p>}
      {state?.ok && <p className="text-sm text-leaf-800" role="status">{state.ok}</p>}
    </form>
  );
}
