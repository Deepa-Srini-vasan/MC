"use client";

import type { ReactNode } from "react";
import { useServerForm } from "@/components/useServerForm";

export type ActionResult = { error?: string; ok?: boolean; message?: string; at?: number } | undefined;

/**
 * A form for a catalogue server action that returns { error | message } and shows the result
 * inline (instead of crashing to an error page). Pass `confirm` to ask before submitting,
 * and `reset` to clear the fields after a successful submit (for "add" forms).
 */
export function ActionForm({
  action,
  children,
  confirm,
  reset,
  className = "",
  messageClassName = "",
}: {
  action: (prev: ActionResult, fd: FormData) => Promise<ActionResult>;
  children: ReactNode;
  confirm?: string;
  reset?: boolean;
  className?: string;
  messageClassName?: string;
}) {
  const [state, onSubmit, pending] = useServerForm(action);
  return (
    <form
      key={reset && state?.ok ? state.at : undefined}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) {
          e.preventDefault();
          return;
        }
        onSubmit(e);
      }}
      className={className}
      aria-busy={pending}
    >
      <fieldset disabled={pending} className="contents">{children}</fieldset>
      {state?.error && <p role="alert" className={`rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 ${messageClassName}`}>{state.error}</p>}
      {!state?.error && state?.message && <p role="status" className={`text-sm text-leaf-700 ${messageClassName}`}>{state.message}</p>}
    </form>
  );
}
