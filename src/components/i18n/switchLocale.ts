import { localizedPath, LOCALE_COOKIE, type Locale } from "@/i18n/config";

/**
 * Switches the storefront language: remembers it (cookie; saved on the account when logged in)
 * and reloads the current page at its language URL (/ta/…, /hi/…, or unprefixed for English).
 * A full page load, so nothing cached in the browser keeps the old language.
 */
export function switchLocale(to: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${to}; path=/; max-age=31536000; samesite=lax`;
  // Logged-in customers: remember it for WhatsApp/SMS messages too (ignored when logged out).
  fetch("/api/account/language", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ language: to }), keepalive: true }).catch(() => {});
  const { pathname, search, hash } = window.location;
  window.location.assign(localizedPath(pathname, to) + search + hash);
}

/** The link target for a language (works without JavaScript: /en/… redirects and sets the cookie). */
export function localeHref(pathname: string, to: Locale) {
  const p = localizedPath(pathname, to);
  return to === "en" ? (p === "/" ? "/en" : `/en${p}`) : p;
}
