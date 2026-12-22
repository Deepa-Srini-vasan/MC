import { NextResponse, type NextRequest } from "next/server";
import { isShownLocale, LOCALE_COOKIE, LOCALE_HEADER, splitLocale, type Locale } from "@/i18n/config";
import { attributionFromVisit, decodeAttribution, encodeAttribution, withoutConsent, UTM_COOKIE, UTM_MAX_AGE } from "@/lib/marketing/utm";

/**
 * Security headers on every page and API response.
 *
 * Content-Security-Policy allows our own files plus:
 *   - Razorpay Checkout (script + payment iframe + API calls)
 *   - Google Analytics 4 / Google Tag Manager and Meta Pixel (loaded only after cookie consent)
 *   - product photos from any https host (CSV import can point at an external image URL)
 *   - product videos: YouTube (youtube-nocookie) and Vimeo players, and MP4 files from any https host
 * Next.js puts small inline scripts in every page, so script-src needs 'unsafe-inline' (a
 * nonce would force every page to render per request). Development also needs 'unsafe-eval'
 * and a websocket for hot reload.
 * To add a new third-party service, add its domain to the matching list below.
 */
const isProd = process.env.NODE_ENV === "production";

const RAZORPAY = ["https://checkout.razorpay.com", "https://api.razorpay.com", "https://*.razorpay.com"];
const CASHFREE = ["https://sdk.cashfree.com", "https://api.cashfree.com", "https://sandbox.cashfree.com", "https://*.cashfree.com"];
const GOOGLE = ["https://www.googletagmanager.com", "https://*.google-analytics.com", "https://*.analytics.google.com", "https://*.googletagmanager.com"];
const META = ["https://connect.facebook.net", "https://www.facebook.com"];

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"} https://checkout.razorpay.com https://sdk.cashfree.com https://www.googletagmanager.com https://connect.facebook.net`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: https:`,
  "font-src 'self' data:",
  // Product videos can be an https MP4 link on any host (Admin → product → Videos).
  "media-src 'self' blob: https:",
  `connect-src 'self' ${[...RAZORPAY, ...CASHFREE, ...GOOGLE, ...META].join(" ")}${isProd ? "" : " ws: wss:"}`,
  // YouTube (privacy mode) and Vimeo players for product videos load only after the shopper presses play.
  `frame-src 'self' https://api.razorpay.com https://checkout.razorpay.com https://*.cashfree.com https://www.facebook.com https://www.youtube-nocookie.com https://player.vimeo.com`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://api.razorpay.com https://api.cashfree.com https://sandbox.cashfree.com https://*.cashfree.com",
  "frame-ancestors 'none'",
  ...(isProd ? ["upgrade-insecure-requests"] : []),
].join("; ");

/** Paths that are never translated: admin, invoices (legal documents), Next internals, static files. */
const ENGLISH_ONLY = /^\/(admin|invoice|_next)(\/|$)|^\/api\/admin(\/|$)|\.[a-z0-9]+$/i;
const YEAR = 60 * 60 * 24 * 365;

/**
 * Storefront language (see src/i18n/config.ts):
 *   /ta/... and /hi/...  → rewritten to the unprefixed page in that language, cookie mc_lang set
 *   /en/...              → redirected to the unprefixed page, cookie mc_lang=en (the switcher uses this)
 *   no prefix            → the mc_lang cookie, else English
 * The page reads the language from the x-mc-locale request header. No Accept-Language redirect
 * (keeps one URL per language for search engines); a suggestion bar offers ta/hi instead.
 */
function localeFor(req: NextRequest): { res: NextResponse; locale: Locale; prefixed: boolean; setCookie: boolean } {
  const { pathname } = req.nextUrl;
  const reqHeaders = new Headers(req.headers);
  const cookieLocale = req.cookies.get(LOCALE_COOKIE)?.value;
  if (ENGLISH_ONLY.test(pathname)) {
    reqHeaders.set(LOCALE_HEADER, "en");
    return { res: NextResponse.next({ request: { headers: reqHeaders } }), locale: "en", prefixed: false, setCookie: false };
  }
  const { locale: prefix, path } = splitLocale(pathname);
  if (prefix === "en" || (prefix && !isShownLocale(prefix))) {
    const url = req.nextUrl.clone();
    url.pathname = path;
    return { res: NextResponse.redirect(url, 307), locale: "en", prefixed: true, setCookie: true };
  }
  if (prefix) {
    reqHeaders.set(LOCALE_HEADER, prefix);
    const url = req.nextUrl.clone();
    url.pathname = path;
    return { res: NextResponse.rewrite(url, { request: { headers: reqHeaders } }), locale: prefix, prefixed: true, setCookie: cookieLocale !== prefix };
  }
  const locale: Locale = isShownLocale(cookieLocale) ? cookieLocale : "en";
  reqHeaders.set(LOCALE_HEADER, locale);
  return { res: NextResponse.next({ request: { headers: reqHeaders } }), locale, prefixed: false, setCookie: false };
}

/**
 * Campaign attribution cookie (mc_utm, see src/lib/marketing/utm.ts): set on a storefront page visit that has
 * utm tags, an ad click id or comes from another site; direct visits leave it alone (last non-direct
 * click, 30 days). Without analytics consent only the link's utm_* tags are kept.
 */
function trackCampaign(req: NextRequest, res: NextResponse) {
  const { pathname, searchParams } = req.nextUrl;
  if (req.method !== "GET" || ENGLISH_ONLY.test(pathname) || pathname.startsWith("/api/")) return;
  if (req.headers.get("next-router-prefetch") || req.headers.get("purpose") === "prefetch") return;
  const consentCookie = req.cookies.get("mc_consent")?.value;
  const declined = consentCookie === "essential";
  const cookieOpts = { path: "/", maxAge: UTM_MAX_AGE, sameSite: "lax" as const, httpOnly: true, secure: isProd };
  const ownHosts = [req.nextUrl.hostname, req.headers.get("host") ?? "", process.env.SITE_URL ? new URL(process.env.SITE_URL).hostname : ""].filter(Boolean);
  const visit = attributionFromVisit(searchParams, req.headers.get("referer"), ownHosts, { consent: !declined });
  if (visit) {
    res.cookies.set(UTM_COOKIE, encodeAttribution(visit), cookieOpts);
    return;
  }
  // The visitor declined analytics: drop the extras (click flags, referrer) from a cookie set earlier.
  const current = req.cookies.get(UTM_COOKIE)?.value;
  if (declined && current) {
    const a = decodeAttribution(current);
    const kept = a && withoutConsent(a);
    if (!kept) res.cookies.delete(UTM_COOKIE);
    else if (a.ref || a.gclid || a.fbclid) res.cookies.set(UTM_COOKIE, encodeAttribution(kept), { ...cookieOpts, maxAge: Math.max(60, UTM_MAX_AGE - (Math.floor(Date.now() / 1000) - kept.at)) });
  }
}

export function middleware(req: NextRequest) {
  const { res, locale, prefixed, setCookie } = localeFor(req);
  if (setCookie) res.cookies.set(LOCALE_COOKIE, locale, { path: "/", maxAge: YEAR, sameSite: "lax" });
  try {
    trackCampaign(req, res);
  } catch {
    // Attribution must never break a page.
  }
  // An unprefixed page's language depends on the cookie: never let a cache mix languages.
  if (!prefixed && !req.nextUrl.pathname.startsWith("/api/")) res.headers.set("Vary", "Cookie");
  const h = res.headers;
  h.set("Content-Security-Policy", csp);
  h.set("X-Content-Type-Options", "nosniff");
  h.set("X-Frame-Options", "DENY");
  h.set("Referrer-Policy", "strict-origin-when-cross-origin");
  // Camera only for our own pages (Admin → Pack orders barcode scanner). Payment allowed for Razorpay.
  h.set("Permissions-Policy", "camera=(self), microphone=(), geolocation=(), payment=(self \"https://api.razorpay.com\" \"https://api.cashfree.com\" \"https://sandbox.cashfree.com\"), usb=()");
  if (isProd) h.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  return res;
}

export const config = {
  // Everything except Next's static build files and image optimiser output.
  // The update upload streams a large file: keep it out of middleware, which copies (and cuts) request bodies over 10 MB.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/admin/updates/upload).*)"],
};
