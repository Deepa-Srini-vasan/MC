"use client";

import Link from "next/link";
import { useEffect } from "react";
import { reportClientError } from "@/components/reportClientError";

export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => reportClientError(error, "admin"), [error]);
  return (
    <div className="mx-auto max-w-lg py-16">
      <div className="card p-8">
        <h1 className="font-display text-xl font-semibold text-ink">This page ran into a problem</h1>
        <p className="mt-2 text-sm text-ink-soft">
          Nothing you saved before this was lost. Try again; if it keeps failing, send the reference below to whoever looks after the website.
          The error has been logged{process.env.NODE_ENV === "production" ? " and reported" : ""}.
        </p>
        {error.digest && <p className="mt-4 rounded-lg bg-gray-50 px-3 py-2 font-mono text-xs text-ink">Reference: {error.digest}</p>}
        {process.env.NODE_ENV !== "production" && error.message && <pre className="mt-4 overflow-auto rounded-lg bg-red-50 p-3 text-xs text-red-800">{error.message}</pre>}
        <div className="mt-6 flex gap-3">
          <button type="button" onClick={reset} className="btn-primary">Try again</button>
          <Link href="/admin" className="btn-ghost">Back to overview</Link>
        </div>
      </div>
    </div>
  );
}
