"use client";

import { useActionState } from "react";
import type { FormResult } from "../../orderActions";

/** A form for a server action that returns { error } or { ok }, showing the message under the button. */
export function ActionForm({
  action,
  submitLabel,
  pendingLabel = "Saving…",
  className = "grid gap-2",
  buttonClass = "btn-primary",
  children,
}: {
  action: (prev: FormResult | undefined, fd: FormData) => Promise<FormResult>;
  submitLabel: string;
  pendingLabel?: string;
  className?: string;
  buttonClass?: string;
  children?: React.ReactNode;
}) {
  const [state, run, pending] = useActionState(action, undefined);
  return (
    <form action={run} className={className}>
      {children}
      <button className={buttonClass} disabled={pending}>{pending ? pendingLabel : submitLabel}</button>
      <p role="status" aria-live="polite" className={`text-sm empty:hidden ${state?.error ? "text-red-700" : "text-leaf-700"}`}>
        {state?.error ?? state?.ok ?? ""}
      </p>
    </form>
  );
}
