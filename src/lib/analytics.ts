/**
 * Browser analytics (GA4 + Meta Pixel), only after the customer accepts analytics cookies.
 *
 * - track() is safe to call anywhere on the client: it does nothing without consent, and queues
 *   events until the tracking config is known (the scripts load after hydration).
 * - Events carry product/order data only — never names, phones, emails or addresses.
 * - Amounts are sent in rupees (GA4/Meta convention), not paise.
 */

export const CONSENT_COOKIE = "mc_consent";
export type Consent = "analytics" | "essential";
/** Fired on window when the customer changes their choice, or asks to see the banner again. */
export const CONSENT_EVENT = "mc:consent";
export const OPEN_CONSENT_EVENT = "mc:open-consent";

export type AnalyticsConfig = { ga4Id: string | null; pixelId: string | null };
export type AnalyticsItem = { item_id: string; item_name?: string; item_variant?: string; price?: number; quantity?: number };
type Params = { currency?: "INR"; value?: number; items?: AnalyticsItem[]; transaction_id?: string; page_path?: string; page_location?: string; page_title?: string; shipping?: number; tax?: number; promotion_id?: string; promotion_name?: string; creative_slot?: string; /** Where an add came from, e.g. "fbt" (frequently bought together) or "upsell" (cart/checkout suggestion). */ source?: string };

type Gtag = (...args: unknown[]) => void;
type Fbq = ((...args: unknown[]) => void) & { callMethod?: (...a: unknown[]) => void; queue?: unknown[]; push?: unknown; loaded?: boolean; version?: string };
declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: Gtag;
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

export function readConsent(): Consent | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(/(?:^|;\s*)mc_consent=(analytics|essential)\b/);
  return (m?.[1] as Consent | undefined) ?? null;
}

export function hasConsent() {
  return readConsent() === "analytics";
}

/** Stores the choice for 6 months. Turning analytics off also clears Google/Meta cookies already set. */
export function writeConsent(c: Consent) {
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${CONSENT_COOKIE}=${c}; Max-Age=${60 * 60 * 24 * 182}; Path=/; SameSite=Lax${secure}`;
  if (c === "essential") clearTrackingCookies();
  window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: c }));
}

function clearTrackingCookies() {
  const names = document.cookie.split(";").map((p) => p.split("=")[0].trim()).filter((n) => /^(_ga|_ga_.+|_gid|_gat.*|_fbp|_fbc)$/.test(n));
  const host = location.hostname;
  const domains = ["", host, `.${host}`, `.${host.split(".").slice(-2).join(".")}`];
  for (const n of names) for (const d of domains) document.cookie = `${n}=; Max-Age=0; Path=/${d ? `; Domain=${d}` : ""}`;
}

let config: AnalyticsConfig | null = null;
const queue: [string, Params][] = [];

/** Called once the scripts are allowed to load (consent given and at least one id set). */
export function initAnalytics(cfg: AnalyticsConfig) {
  if (config) return;
  config = cfg;
  if (cfg.ga4Id) {
    window.dataLayer = window.dataLayer || [];
    // gtag.js reads the `arguments` objects from dataLayer, so this must stay a plain function.
    window.gtag = window.gtag || function gtag() {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    };
    window.gtag("js", new Date());
    // Page views are sent by hand on route changes (App Router doesn't reload pages).
    window.gtag("config", cfg.ga4Id, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false });
  }
  if (cfg.pixelId && !window.fbq) {
    // Meta's standard queue stub; fbevents.js picks the queue up when it loads.
    const n: Fbq = function (...args: unknown[]) {
      if (n.callMethod) n.callMethod(...args);
      else n.queue!.push(args);
    };
    n.push = n;
    n.loaded = true;
    n.version = "2.0";
    n.queue = [];
    window.fbq = n;
    if (!window._fbq) window._fbq = n;
    window.fbq("init", cfg.pixelId);
  }
  for (const [e, p] of queue.splice(0)) send(e, p);
}

const META: Record<string, string> = {
  page_view: "PageView",
  view_item: "ViewContent",
  add_to_cart: "AddToCart",
  begin_checkout: "InitiateCheckout",
  purchase: "Purchase",
};

function send(event: string, p: Params) {
  if (!config) return;
  if (config.ga4Id && window.gtag) window.gtag("event", event, { ...p, send_to: config.ga4Id });
  const meta = META[event];
  if (config.pixelId && window.fbq && meta) {
    if (meta === "PageView") return window.fbq("track", "PageView");
    const items = p.items ?? [];
    const data = {
      content_type: "product",
      content_ids: items.map((i) => i.item_id),
      contents: items.map((i) => ({ id: i.item_id, quantity: i.quantity ?? 1, item_price: i.price })),
      num_items: items.reduce((s, i) => s + (i.quantity ?? 1), 0),
      ...(p.value != null ? { value: p.value, currency: p.currency ?? "INR" } : {}),
    };
    // eventID lets Meta de-duplicate a purchase if it's ever sent twice.
    if (p.transaction_id) window.fbq("track", meta, data, { eventID: p.transaction_id });
    else window.fbq("track", meta, data);
  }
}

/** Sends an analytics event. No-op without analytics consent. */
export function track(event: "page_view" | "view_item" | "add_to_cart" | "begin_checkout" | "purchase" | "view_promotion" | "select_promotion", params: Params = {}) {
  if (typeof window === "undefined" || !hasConsent()) return;
  if (!config) {
    if (queue.length < 30) queue.push([event, params]);
    return;
  }
  send(event, params);
}

/** Like track(), but at most once per key on this browser (e.g. a purchase on page refresh). */
export function trackOnce(key: string, event: Parameters<typeof track>[0], params: Params) {
  if (typeof window === "undefined" || !hasConsent()) return;
  const k = `mc_tracked_${key}`;
  try {
    if (localStorage.getItem(k)) return;
    localStorage.setItem(k, "1");
  } catch {
    return; // can't remember it, so don't risk double counting
  }
  track(event, params);
}

export const toRupees = (paise: number) => Math.round(paise) / 100;
