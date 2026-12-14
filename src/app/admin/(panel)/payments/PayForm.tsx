"use client";

import { useServerForm } from "@/components/useServerForm";
import type { PayFormResult } from "../../paymentActions";

/**
 * Form for a payments server action that returns { error } or { ok }. Keeps what was typed
 * (useServerForm doesn't reset the form) and announces the result to screen readers.
 */
export function PayForm({
  action,
  submitLabel,
  pendingLabel = "Working…",
  className = "grid gap-3",
  buttonClass = "btn-primary",
  disabled = false,
  resetOnSuccess = false,
  footerClass = "",
  children,
}: {
  action: (prev: PayFormResult | undefined, fd: FormData) => Promise<PayFormResult>;
  submitLabel: string;
  pendingLabel?: string;
  className?: string;
  buttonClass?: string;
  disabled?: boolean;
  resetOnSuccess?: boolean;
  /** Extra classes for the button row and message (e.g. padding when the form is a table card). */
  footerClass?: string;
  children?: React.ReactNode;
}) {
  const [state, onSubmit, pending] = useServerForm(action);
  return (
    <form onSubmit={onSubmit} className={className} key={resetOnSuccess ? state?.ok : undefined}>
      {children}
      <div className={`flex flex-wrap items-center gap-3 ${footerClass}`}>
        <button className={`${buttonClass} disabled:cursor-not-allowed disabled:opacity-50`} disabled={pending || disabled}>{pending ? pendingLabel : submitLabel}</button>
      </div>
      <p role="status" aria-live="polite" className={`text-sm empty:hidden ${footerClass} ${state?.error ? "text-red-700" : "text-leaf-700"}`}>
        {state?.error ?? state?.ok ?? ""}
      </p>
    </form>
  );
}
