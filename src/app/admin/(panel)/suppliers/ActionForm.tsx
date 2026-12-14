"use client";

import { useActionState, useEffect, useRef, startTransition } from "react";

type Result = { error?: string; ok?: string };

/**
 * Form for a purchasing server action returning { error } / { ok } (or redirecting).
 * Typed values survive an error; `confirmText` asks before submitting; `resetOnOk` clears after success.
 */
export function ActionForm({
  action,
  submitLabel,
  pendingLabel = "Saving…",
  className = "grid gap-3",
  buttonClass = "btn-primary",
  confirmText,
  resetOnOk = false,
  children,
}: {
  action: (prev: Result | undefined, fd: FormData) => Promise<Result>;
  submitLabel: string;
  pendingLabel?: string;
  className?: string;
  buttonClass?: string;
  confirmText?: string;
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
      // Posting (never GET) means a click before the page is interactive can't put form values in the URL.
      method="post"
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        if (confirmText && !window.confirm(confirmText)) return;
        const fd = new FormData(e.currentTarget);
        startTransition(() => run(fd));
      }}
    >
      {children}
      <button className={buttonClass} disabled={pending}>{pending ? pendingLabel : submitLabel}</button>
      <p role="status" aria-live="polite" className={`basis-full text-sm empty:hidden ${state?.error ? "font-semibold text-red-700" : "text-leaf-700"}`}>
        {state?.error ?? state?.ok ?? ""}
      </p>
    </form>
  );
}

/** Plain-action button (no result message) that asks for confirmation first. */
export function ConfirmSubmit({ label, confirmText, className = "btn-ghost" }: { label: string; confirmText: string; className?: string }) {
  return (
    <button
      className={className}
      onClick={(e) => {
        if (!window.confirm(confirmText)) e.preventDefault();
      }}
    >
      {label}
    </button>
  );
}
