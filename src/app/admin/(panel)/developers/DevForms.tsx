"use client";

import { useState } from "react";
import { useServerForm } from "@/components/useServerForm";
import type { DevResult } from "../../developerActions";

/** A form for the developer actions; shows a newly made key or secret once, with a copy button. */
export function DevForm({ action, submitLabel, pendingLabel = "Saving…", className = "grid gap-3", buttonClass = "btn-primary justify-self-start", confirmText, children }: {
  action: (prev: DevResult, fd: FormData) => Promise<DevResult>;
  submitLabel: string; pendingLabel?: string; className?: string; buttonClass?: string; confirmText?: string; children?: React.ReactNode;
}) {
  const [state, onSubmit, pending] = useServerForm(action);
  const [copied, setCopied] = useState(false);
  return (
    <form
      onSubmit={(e) => { if (confirmText && !confirm(confirmText)) { e.preventDefault(); return; } setCopied(false); onSubmit(e); }}
      className={className}
      key={state?.reveal ? state.reveal.value : undefined}
    >
      {children}
      <button className={buttonClass} disabled={pending}>{pending ? pendingLabel : submitLabel}</button>
      {state?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>}
      {state?.ok && !state.reveal && <p role="status" className="text-sm text-leaf-700">{state.ok}</p>}
      {state?.reveal && (
        <div role="status" className="grid gap-2 rounded-lg border border-grain-500 bg-grain-50 p-3 text-sm">
          <p className="font-semibold">{state.ok}</p>
          <label className="text-xs text-ink-soft" htmlFor={`reveal-${state.reveal.label}`}>{state.reveal.label}</label>
          <div className="flex gap-2">
            <input id={`reveal-${state.reveal.label}`} readOnly value={state.reveal.value} className="input font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn-ghost px-3" onClick={() => navigator.clipboard.writeText(state.reveal!.value).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</button>
          </div>
        </div>
      )}
    </form>
  );
}
