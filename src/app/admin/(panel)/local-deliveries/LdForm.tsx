"use client";

import { useServerForm } from "@/components/useServerForm";
import type { FormResult } from "../../orderActions";

/**
 * Small form for the local delivery server actions (src/app/admin/localDeliveryActions.ts):
 * submits through onSubmit (so typed values survive an error) and shows the { ok | error } message.
 * resetOnOk clears the fields after a success (e.g. "add another").
 */
export function LdForm({
  action, submitLabel, pendingLabel = "Saving…", className = "grid gap-2", buttonClass = "btn-primary", resetOnOk, children, ariaLabel,
}: {
  action: (prev: FormResult | undefined, fd: FormData) => Promise<FormResult>;
  submitLabel?: string;
  pendingLabel?: string;
  className?: string;
  buttonClass?: string;
  resetOnOk?: boolean;
  children?: React.ReactNode;
  ariaLabel?: string;
}) {
  const [state, onSubmit, pending] = useServerForm<FormResult | undefined>(action);
  return (
    <form method="post" onSubmit={onSubmit} className={className} key={resetOnOk ? state?.ok ?? "" : undefined} aria-label={ariaLabel} encType="multipart/form-data">
      {children}
      {submitLabel && <button className={buttonClass} disabled={pending}>{pending ? pendingLabel : submitLabel}</button>}
      <p role="status" aria-live="polite" className={`text-sm empty:hidden ${state?.error ? "text-red-700" : "text-leaf-700"}`}>
        {state?.error ?? state?.ok ?? ""}
      </p>
    </form>
  );
}
