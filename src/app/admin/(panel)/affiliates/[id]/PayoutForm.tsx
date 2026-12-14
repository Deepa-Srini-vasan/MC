"use client";

import { useServerForm } from "@/components/useServerForm";
import { payAffiliate } from "../../../affiliateActions";

/** Records that everything earned and unpaid was paid (one payout), with the transfer reference. */
export function PayoutForm({ id, owedLabel }: { id: string; owedLabel: string }) {
  const [state, onSubmit, pending] = useServerForm(payAffiliate);
  return (
    <form onSubmit={onSubmit} className="grid gap-3" key={String(state?.ok && state.at)}>
      <input type="hidden" name="id" value={id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="po-ref" className="label">UPI / bank reference</label>
          <input id="po-ref" name="reference" required maxLength={80} className="input" />
        </div>
        <div>
          <label htmlFor="po-note" className="label">Note (optional)</label>
          <input id="po-note" name="note" maxLength={300} className="input" />
        </div>
      </div>
      <p className="text-xs text-ink-soft">Pay the partner first (UPI or bank transfer), then record it here. This marks all earned commission ({owedLabel}) as paid.</p>
      {state?.error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>}
      {!state?.error && state?.message && <p role="status" className="rounded-xl bg-leaf-50 px-3 py-2 text-sm text-leaf-800">{state.message}</p>}
      <button className="btn-primary justify-self-start disabled:opacity-50" disabled={pending}>{pending ? "Recording…" : `Record payout of ${owedLabel}`}</button>
    </form>
  );
}
