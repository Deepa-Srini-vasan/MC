/**
 * Campaign (UTM) attribution: where an order's customer came from.
 *
 * Pure functions only (no Node or Next imports), so src/middleware.ts (edge runtime), the order
 * routes and the tests can all use them.
 *
 * - On landing, middleware reads utm_source / utm_medium / utm_campaign, whether a gclid or fbclid
 *   was present (yes/no only, never the id) and the referring site's host (never the full URL), and
 *   stores them in the first-party httpOnly cookie `mc_utm` for 30 days.
 * - Last non-direct click: a visit with campaign tags or from another site replaces the cookie;
 *   a direct visit (typed address, bookmark, our own pages, payment-gateway returns) never does.
 * - Every value is a short code: lowercase, a–z 0–9 _ -, at most 60 characters.
 * - Consent (cookie banner, src/lib/marketing/analytics.ts): when the visitor declined analytics cookies we
 *   keep only the utm_* tags that were in the link. The click-id flags, the referring host and
 *   sources worked out from the referrer are kept only with analytics consent; they are dropped
 *   from the cookie once the visitor declines, and only saved on an order when consent is given.
 */

export const UTM_COOKIE = "mc_utm";
export const UTM_MAX_AGE = 60 * 60 * 24 * 30; // 30 days, in seconds
const MAX = 60;

export type Attribution = {
  source: string | null;
  medium: string | null;
  campaign: string | null;
  /** Referring site's host, e.g. "instagram.com" */
  ref: string | null;
  gclid: boolean;
  fbclid: boolean;
  /** true when source/medium came from utm_* tags in the link (not worked out from a referrer or click id) */
  tagged: boolean;
  /** when it was captured (seconds since 1970) */
  at: number;
};

/** "Diwali Sale!" → "diwali-sale". Returns null when nothing usable is left. */
export function cleanCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\s+./:]+/g, "-")
    .replace(/[^a-z0-9_-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "")
    .slice(0, MAX)
    .replace(/[-_]+$/g, "");
  return s || null;
}

/** Host of a referrer URL, lowercase without "www.", or null if it isn't a normal http(s) URL. */
export function refHost(referrer: string | null | undefined): string | null {
  if (!referrer) return null;
  try {
    const u = new URL(referrer);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    const h = u.hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
    return /^[a-z0-9.-]{1,60}$/.test(h) ? h : null;
  } catch {
    return null;
  }
}

/** Sites that send visitors back to us mid-purchase or are ourselves: never counted as a source. */
const IGNORED_REFERRERS = ["razorpay.com", "rzp.io", "paytm.com", "phonepe.com", "payu.in", "cashfree.com", "localhost", "127.0.0.1"];
const isUnder = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

const SEARCH = ["google", "bing", "duckduckgo", "yahoo", "ecosia", "yandex", "baidu", "brave"];
const SOCIAL: Record<string, string> = {
  "instagram.com": "instagram", "facebook.com": "facebook", "fb.com": "facebook", "fb.me": "facebook", "messenger.com": "facebook",
  "t.co": "twitter", "twitter.com": "twitter", "x.com": "twitter", "youtube.com": "youtube", "youtu.be": "youtube",
  "linkedin.com": "linkedin", "lnkd.in": "linkedin", "pinterest.com": "pinterest", "pin.it": "pinterest", "reddit.com": "reddit",
  "whatsapp.com": "whatsapp", "wa.me": "whatsapp", "telegram.org": "telegram", "t.me": "telegram", "sharechat.com": "sharechat", "threads.net": "threads",
};
const SUFFIXES = new Set(["com", "in", "co", "org", "net", "uk", "io", "app", "me", "info", "gov", "edu", "ac", "nic", "res", "firm", "gen", "ind", "biz", "shop", "store"]);

/** Source and medium for a visit from another site with no utm tags: google/organic, instagram/social, example/referral. */
export function classifyReferrer(host: string): { source: string; medium: string } {
  for (const [domain, source] of Object.entries(SOCIAL)) if (isUnder(host, domain)) return { source, medium: "social" };
  const labels = host.split(".");
  while (labels.length > 1 && SUFFIXES.has(labels[labels.length - 1])) labels.pop();
  const name = cleanCode(labels[labels.length - 1]) ?? "referral";
  return { source: name, medium: SEARCH.includes(name) ? "organic" : "referral" };
}

/**
 * What this visit says about where the customer came from, or null for a direct visit.
 * `ownHost` is the host the request was made to (and SITE_URL's host), so our own pages never count.
 */
export function attributionFromVisit(
  params: URLSearchParams,
  referrer: string | null,
  ownHosts: string[],
  opts: { consent: boolean; now?: number },
): Attribution | null {
  const now = Math.floor((opts.now ?? Date.now()) / 1000);
  const source = cleanCode(params.get("utm_source"));
  const medium = cleanCode(params.get("utm_medium"));
  const campaign = cleanCode(params.get("utm_campaign"));
  const gclid = opts.consent && !!params.get("gclid");
  const fbclid = opts.consent && !!params.get("fbclid");
  let ref = opts.consent ? refHost(referrer) : null;
  const own = ownHosts.map((h) => h.toLowerCase().replace(/^www\./, "").replace(/:\d+$/, ""));
  if (ref && (own.some((h) => isUnder(ref!, h)) || IGNORED_REFERRERS.some((d) => isUnder(ref!, d)))) ref = null;

  if (source || medium || campaign) {
    return { source, medium, campaign, ref, gclid, fbclid, tagged: true, at: now };
  }
  if (gclid) return { source: "google", medium: "cpc", campaign: null, ref, gclid, fbclid, tagged: false, at: now };
  if (fbclid) return { source: ref ? classifyReferrer(ref).source : "facebook", medium: "social", campaign: null, ref, gclid, fbclid, tagged: false, at: now };
  if (ref) return { ...classifyReferrer(ref), campaign: null, ref, gclid: false, fbclid: false, tagged: false, at: now };
  return null;
}

/** Cookie value: a short query string of already-clean codes. */
export function encodeAttribution(a: Attribution): string {
  const p = new URLSearchParams();
  if (a.source) p.set("s", a.source);
  if (a.medium) p.set("m", a.medium);
  if (a.campaign) p.set("c", a.campaign);
  if (a.ref) p.set("r", a.ref);
  if (a.gclid) p.set("g", "1");
  if (a.fbclid) p.set("f", "1");
  if (a.tagged) p.set("x", "1");
  p.set("t", String(a.at));
  return p.toString();
}

/** Reads the cookie back, re-cleaning every value (a cookie can be edited by hand). Null if missing, invalid or older than 30 days. */
export function decodeAttribution(raw: string | null | undefined, now = Date.now()): Attribution | null {
  if (!raw || raw.length > 400) return null;
  let p: URLSearchParams;
  try {
    p = new URLSearchParams(raw);
  } catch {
    return null;
  }
  const at = Number(p.get("t"));
  if (!Number.isFinite(at) || at <= 0) return null;
  const age = Math.floor(now / 1000) - at;
  if (age > UTM_MAX_AGE || age < -300) return null;
  const a: Attribution = {
    source: cleanCode(p.get("s")),
    medium: cleanCode(p.get("m")),
    campaign: cleanCode(p.get("c")),
    ref: /^[a-z0-9.-]{1,60}$/.test(p.get("r") ?? "") ? p.get("r") : null,
    gclid: p.get("g") === "1",
    fbclid: p.get("f") === "1",
    tagged: p.get("x") === "1",
    at,
  };
  return a.source || a.medium || a.campaign || a.ref ? a : null;
}

/**
 * What may be kept without analytics consent: only the utm_* tags that were in the link.
 * Returns null when nothing is left (the visit was attributed from a referrer or click id only).
 */
export function withoutConsent(a: Attribution): Attribution | null {
  if (!a.tagged) return null;
  return { ...a, ref: null, gclid: false, fbclid: false };
}

/** The fields stored on an Order. Analytics consent decides whether the extras are included. */
export function orderUtmFields(a: Attribution | null, consent: boolean) {
  const v = a && !consent ? withoutConsent(a) : a;
  return {
    utmSource: v?.source ?? null,
    utmMedium: v?.medium ?? null,
    utmCampaign: v?.campaign ?? null,
    landingRef: v?.ref ?? null,
    hasGclid: !!v?.gclid,
    hasFbclid: !!v?.fbclid,
  };
}

/** "instagram / social / diwali-sale" (missing parts shown as "–"), or null when the order has none. */
export function describeUtm(o: { utmSource: string | null; utmMedium: string | null; utmCampaign: string | null }) {
  if (!o.utmSource && !o.utmMedium && !o.utmCampaign) return null;
  return [o.utmSource, o.utmMedium, o.utmCampaign].map((x) => x || "–").join(" / ");
}

/**
 * Appends utm tags to a link we send (WhatsApp/SMS), keeping it short. Only for our own store links;
 * tags already in the link win. Handles "#fragment" and existing "?query".
 */
export function tagLink(link: string, tags: { source: string; medium: string; campaign?: string | null }, ownOrigin: string): string {
  if (!link) return link;
  const isOwn = link.startsWith("/") ? !link.startsWith("//") : link === ownOrigin || link.startsWith(`${ownOrigin}/`) || link.startsWith(`${ownOrigin}?`) || link.startsWith(`${ownOrigin}#`);
  if (!isOwn || /[?&]utm_/.test(link)) return link;
  const cut = link.indexOf("#");
  const beforeHash = cut === -1 ? link : link.slice(0, cut);
  const hash = cut === -1 ? undefined : link.slice(cut + 1);
  const q = new URLSearchParams();
  const s = cleanCode(tags.source), m = cleanCode(tags.medium), c = cleanCode(tags.campaign);
  if (s) q.set("utm_source", s);
  if (m) q.set("utm_medium", m);
  if (c) q.set("utm_campaign", c);
  const qs = q.toString();
  if (!qs) return link;
  return `${beforeHash}${beforeHash.includes("?") ? "&" : "?"}${qs}${hash !== undefined ? `#${hash}` : ""}`;
}
