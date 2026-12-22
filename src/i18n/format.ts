import { HTML_LANG, type Locale } from "./config";

/**
 * Locale-aware formatting. Money keeps ₹ and Indian digit grouping in every language
 * (use rupees() from src/lib/core/money.ts); digits always stay 0-9 (numberingSystem latn).
 */

export function formatNumber(n: number, _locale?: Locale, opts: Intl.NumberFormatOptions = {}) {
  return n.toLocaleString("en-IN", opts);
}

/** "2 Dec 2026" / "2 டிச., 2026" / "2 दिस॰ 2026" (IST). */
export function formatDate(d: Date | string | number, locale: Locale, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) {
  return new Intl.DateTimeFormat(HTML_LANG[locale], { timeZone: "Asia/Kolkata", numberingSystem: "latn", ...opts }).format(new Date(d));
}

export function formatDateTime(d: Date | string | number, locale: Locale) {
  return formatDate(d, locale, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}
