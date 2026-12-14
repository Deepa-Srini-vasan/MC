"use client";

/**
 * Sends a browser-side error to /api/client-error once. Server errors are already reported by
 * src/instrumentation.ts, so errors with a digest (they came from the server) are skipped.
 */
export function reportClientError(error: Error & { digest?: string }, area: "store" | "admin" | "global") {
  if (error.digest) return;
  try {
    const body = JSON.stringify({ message: error.message, stack: error.stack, area, path: location.pathname });
    if (!navigator.sendBeacon?.("/api/client-error", new Blob([body], { type: "application/json" }))) {
      fetch("/api/client-error", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
    }
  } catch {
    // never let error reporting throw
  }
}
