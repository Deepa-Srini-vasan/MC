/**
 * Error reporting. reportError() always writes to the server log and, when ERROR_WEBHOOK_URL is
 * set, posts a short message to it (Slack incoming webhook or Discord webhook; both accept the
 * JSON below). At most 10 reports a minute, and the same error once per 5 minutes, so a broken
 * page can't flood the channel. No request bodies, cookies or secrets are sent.
 */
const g = globalThis as unknown as { __errReports?: { sent: number[]; seen: Map<string, number> } };
const state = (g.__errReports ??= { sent: [], seen: new Map() });

const PER_MINUTE = 10;
const SAME_ERROR_MS = 5 * 60_000;

export type ErrorContext = Record<string, string | number | boolean | null | undefined>;

/** Removes things that look like secrets/tokens/phones from text before it leaves the server. */
function scrub(s: string) {
  return s
    .replace(/(Bearer\s+)[\w.~+/-]+=*/gi, "$1[redacted]")
    .replace(/\b(key|secret|token|password|authkey|signature)=([^&\s]+)/gi, "$1=[redacted]")
    .replace(/\b(?:\+?91[- ]?)?[6-9]\d{9}\b/g, "[phone]")
    .slice(0, 1500);
}

export async function reportError(err: unknown, context: ErrorContext = {}) {
  const e = err instanceof Error ? err : new Error(String(err));
  console.error(`[error] ${context.where ?? ""}`, e);

  const url = process.env.ERROR_WEBHOOK_URL;
  if (!url) return;
  const now = Date.now();
  const fingerprint = `${context.where ?? ""}:${e.message}`.slice(0, 300);
  if ((state.seen.get(fingerprint) ?? 0) > now - SAME_ERROR_MS) return;
  state.sent = state.sent.filter((t) => t > now - 60_000);
  if (state.sent.length >= PER_MINUTE) return;
  state.sent.push(now);
  state.seen.set(fingerprint, now);
  if (state.seen.size > 500) for (const [k, t] of state.seen) if (t < now - SAME_ERROR_MS) state.seen.delete(k);

  const ctx = Object.entries(context)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${k}: ${scrub(String(v))}`)
    .join("\n");
  const stack = scrub((e.stack ?? "").split("\n").slice(1, 6).join("\n"));
  const text = [`:rotating_light: Nutri Foodzee error (${process.env.NODE_ENV ?? "unknown"})`, `*${scrub(e.message)}*`, ctx, stack && "```" + stack + "```"].filter(Boolean).join("\n").slice(0, 1900);
  try {
    // Slack reads `text`, Discord reads `content`.
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, content: text }),
      signal: AbortSignal.timeout(5_000),
      cache: "no-store",
    });
  } catch {
    // Reporting must never break the request that failed.
  }
}
