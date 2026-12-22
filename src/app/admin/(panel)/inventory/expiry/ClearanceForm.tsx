"use client";

import { useActionState } from "react";
import { startClearance, type ClearanceResult } from "../../../expiryActions";

export function ClearanceForm({ batchId, suggested }: { batchId: string; suggested: number }) {
  const [state, action, pending] = useActionState<ClearanceResult, FormData>(startClearance, null);
  if (state?.ok) return <p role="status" className="text-xs font-semibold text-leaf-700">{state.ok}</p>;
  return (
    <form action={action} className="flex flex-wrap items-center gap-1.5">
      <input type="hidden" name="batchId" value={batchId} />
      <label className="sr-only" htmlFor={`pct-${batchId}`}>Clearance discount %</label>
      <input id={`pct-${batchId}`} name="pct" type="number" min={5} max={70} defaultValue={suggested} className="input w-16 px-2 py-1 text-sm" />
      <span className="text-xs">% off</span>
      <button className="btn-ghost px-2.5 py-1 text-xs" disabled={pending}>{pending ? "Starting…" : "Start clearance"}</button>
      {state?.error && <p role="alert" className="w-full text-xs text-red-700">{state.error}</p>}
    </form>
  );
}
