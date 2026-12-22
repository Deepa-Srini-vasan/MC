/**
 * Storefront languages. English is the source; Tamil, Hindi, Telugu, Malayalam and Kannada are translations.
 * The admin, invoices and API responses stay English.
 *
 * How the language is chosen (src/middleware.ts):
 *   /ta/..., /hi/..., /te/..., /ml/..., /kn/...  → that language (rewritten to the unprefixed page, cookie mc_lang set)
 *   no prefix           → the mc_lang cookie, else English
 * The page reads it from the x-mc-locale request header (src/i18n/server.ts → getLocale()).
 */
export const LOCALES = ["en", "ta", "hi", "te", "ml", "kn"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";
/**
 * Languages customers can pick. 16 Dec 2026: the client asked for Hindi, Telugu, Malayalam and Kannada
 * next to English and Tamil. A language left out here is not offered: /xx/... redirects to English and a
 * saved choice falls back to English.
 */
export const SHOWN_LOCALES = ["en", "ta", "hi", "te", "ml", "kn"] as const satisfies readonly Locale[];
export const isShownLocale = (v: unknown): v is Locale => typeof v === "string" && (SHOWN_LOCALES as readonly string[]).includes(v);
/** Languages with a translated storefront (en is the default and needs no prefix). */
export const TRANSLATED_LOCALES = ["ta", "hi", "te", "ml", "kn"] as const satisfies readonly Locale[];

export const LOCALE_COOKIE = "mc_lang";
export const LOCALE_HEADER = "x-mc-locale";
/** Set once the language suggestion bar is dismissed. */
export const LOCALE_HINT_COOKIE = "mc_lang_hint";

export const isLocale = (v: unknown): v is Locale => typeof v === "string" && (LOCALES as readonly string[]).includes(v);

/** BCP 47 tag for <html lang>, Intl and hreflang. */
export const HTML_LANG: Record<Locale, string> = { en: "en-IN", ta: "ta-IN", hi: "hi-IN", te: "te-IN", ml: "ml-IN", kn: "kn-IN" };
/** Each language's own name (shown in the switcher). */
export const LOCALE_NAME: Record<Locale, string> = { en: "English", ta: "தமிழ்", hi: "हिन्दी", te: "తెలుగు", ml: "മലയാളം", kn: "ಕನ್ನಡ" };
/** The language's name in English (admin screens). */
export const LOCALE_ENGLISH_NAME: Record<Locale, string> = { en: "English", ta: "Tamil", hi: "Hindi", te: "Telugu", ml: "Malayalam", kn: "Kannada" };
/** Short switcher label. */
export const LOCALE_SHORT: Record<Locale, string> = { en: "EN", ta: "த", hi: "हि", te: "తె", ml: "മ", kn: "ಕ" };

/**
 * First path segments of storefront pages that may carry a language prefix (/ta, /hi, /te, /ml, /kn).
 * Never admin, api, invoice, Next internals or static files.
 */
export const STOREFRONT_SEGMENTS = new Set([
  "", "account", "b2b", "boxes", "business", "c", "cart", "checkout", "compare", "faq", "gift-cards", "login", "offline",
  "order", "p", "pages", "pay", "play", "policies", "privacy-request", "recipes", "search", "story", "subscribe", "track", "unsubscribe",
]);

/** Splits "/ta/p/x" into { locale: "ta", path: "/p/x" }. Unprefixed paths give locale null. */
export function splitLocale(pathname: string): { locale: Locale | null; path: string } {
  const m = pathname.match(/^\/(en|ta|hi|te|ml|kn)(\/.*)?$/);
  if (!m) return { locale: null, path: pathname || "/" };
  const rest = m[2] || "/";
  const seg = rest.split("/")[1] ?? "";
  if (!STOREFRONT_SEGMENTS.has(seg)) return { locale: null, path: pathname };
  return { locale: m[1] as Locale, path: rest };
}

/** The public URL path of a page in a language: "/p/x" → "/ta/p/x"; English stays unprefixed. */
export function localizedPath(path: string, locale: Locale) {
  const clean = splitLocale(path.startsWith("/") ? path : `/${path}`).path;
  if (locale === DEFAULT_LOCALE) return clean;
  return clean === "/" ? `/${locale}` : `/${locale}${clean}`;
}
