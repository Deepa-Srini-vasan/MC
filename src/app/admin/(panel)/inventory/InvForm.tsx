"use client";

import { useActionState, useEffect, useRef, startTransition } from "react";

type Result = { error?: string; ok?: string };

/**
 * Form for an inventory server action that returns { error } or { ok }, showing the message next to the button.
 * Typed values are kept when the action returns an error; `resetOnOk` clears the form after success.
 */
export function InvForm({
  action,
  submitLabel,
  pendingLabel = "Saving…",
  className = "grid gap-2",
  buttonClass = "btn-primary",
  resetOnOk = false,
  children,
}: {
  action: (prev: Result | undefined, fd: FormData) => Promise<Result>;
  submitLabel: string;
  pendingLabel?: string;
  className?: string;
  buttonClass?: string;
  resetOnOk?: boolean;
  children?: React.ReactNode;
}) {
  const [state, run, pending] = useActionState(action, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (resetOnOk && state?.ok) ref.current?.reset();
  }, [state, resetOnOk]);
  return (
    <form
      ref={ref}
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => run(fd));
      }}
    >
      {children}
      <button className={buttonClass} disabled={pending}>{pending ? pendingLabel : submitLabel}</button>
      <p role="status" aria-live="polite" className={`basis-full text-sm empty:hidden ${state?.error ? "text-red-700" : "text-leaf-700"}`}>
        {state?.error ?? state?.ok ?? ""}
      </p>
    </form>
  );
}
