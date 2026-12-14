import type { TFn } from "./core";
import apiEn from "./en/api";

/**
 * Storefront API routes answer in English with a stable `code` (e.g. { error: "Your cart is empty", code: "cart_empty" }).
 * The browser shows them in the visitor's language:
 *   1. by code      → t("api.<code>")
 *   2. by message   → the api.* key whose English text is exactly this message (routes without a code yet)
 *   3. otherwise    → the English message as sent (dynamic text, e.g. names of sold-out products)
 * Add new messages to src/i18n/en/api.ts (+ ta/hi) under the code you return.
 */
/** Any translator (useT() / getT() give TFn<TKey>): only the run-time lookups are needed here. */
type AnyT = Pick<TFn, "dyn" | "has">;

const byEnglish = new Map<string, string>();
for (const [k, v] of Object.entries(apiEn as Record<string, unknown>)) if (typeof v === "string") byEnglish.set(v.trim(), k);

export type ApiErrorBody = { error?: unknown; code?: unknown; message?: unknown } | null | undefined;

export function apiErrorText(t: AnyT, body: ApiErrorBody | string, fallback?: string): string {
  const b = typeof body === "string" ? { error: body } : body ?? {};
  const code = typeof b.code === "string" ? b.code : null;
  if (code && t.has(`api.${code}`)) return t.dyn(`api.${code}`);
  const msg = typeof b.error === "string" ? b.error : typeof b.message === "string" ? b.message : null;
  if (msg) {
    const k = byEnglish.get(msg.trim());
    return k ? t.dyn(`api.${k}`) : msg;
  }
  return fallback ?? t.dyn("common.error");
}

/** Translates a known English message (e.g. from a server action shared with the admin); unknown text passes through. */
export function translateMessage(t: AnyT, msg: string | null | undefined): string {
  if (!msg) return "";
  const k = byEnglish.get(msg.trim());
  return k ? t.dyn(`api.${k}`) : msg;
}
