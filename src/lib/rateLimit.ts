import { NextResponse } from "next/server";

/**
 * Small in-memory sliding-window rate limiter, keyed by client IP + route.
 * NOTE: counts live in this server process only. With several instances (or serverless) each
 * keeps its own counts, so the real limit is max × instances. Use Redis or the hosting
 * provider's WAF rules if that matters.
 */
const g = globalThis as unknown as { __rateHits?: Map<string, number[]> };
const hits: Map<string, number[]> = (g.__rateHits ??= new Map());

/**
 * Records one hit for `key`. Returns 0 when allowed, otherwise the seconds until the oldest
 * hit in the window expires (for Retry-After).
 */
export function hit(key: string, max: number, windowMs: number): number {
  const now = Date.now();
  if (hits.size > 10_000) for (const [k, ts] of hits) if (!ts.length || ts[ts.length - 1] <= now - windowMs) hits.delete(k);
  const list = (hits.get(key) ?? []).filter((t: number) => t > now - windowMs);
  if (list.length >= max) {
    hits.set(key, list);
    return Math.max(1, Math.ceil((list[0] + windowMs - now) / 1000));
  }
  list.push(now);
  hits.set(key, list);
  return 0;
}

/** Client IP. Uses the last X-Forwarded-For hop (the one our own proxy adds), else X-Real-IP. */
export function clientIp(headers: Headers) {
  const xff = headers.get("x-forwarded-for");
  const last = xff?.split(",").map((s) => s.trim()).filter(Boolean).pop();
  return (last || headers.get("x-real-ip") || "local").slice(0, 64);
}

export const LIMITS = {
  otpSend: { max: 5, windowMs: 10 * 60_000 },
  otpVerify: { max: 15, windowMs: 10 * 60_000 },
  passwordLogin: { max: 10, windowMs: 10 * 60_000 },
  passwordSet: { max: 10, windowMs: 10 * 60_000 },
  orders: { max: 10, windowMs: 10 * 60_000 },
  cartQuote: { max: 120, windowMs: 60_000 },
  quickView: { max: 120, windowMs: 60_000 },
  searchSuggest: { max: 240, windowMs: 60_000 },
  codCheck: { max: 30, windowMs: 60_000 },
  stockAlerts: { max: 20, windowMs: 10 * 60_000 },
  wishlist: { max: 60, windowMs: 60_000 },
  push: { max: 20, windowMs: 10 * 60_000 },
  reviews: { max: 5, windowMs: 10 * 60_000 },
  returns: { max: 5, windowMs: 10 * 60_000 },
  giftCards: { max: 10, windowMs: 10 * 60_000 },
  giftCardRedeem: { max: 20, windowMs: 10 * 60_000 },
  orderSelfService: { max: 10, windowMs: 10 * 60_000 },
  recommendations: { max: 120, windowMs: 60_000 },
  deliverySlots: { max: 120, windowMs: 60_000 },
  // Riders typing the customer's delivery code (per rider; each order also allows only 5 wrong codes)
  deliveryOtp: { max: 20, windowMs: 10 * 60_000 },
  // Privacy: data downloads per customer, and privacy requests (account page per customer, public form per IP)
  privacyExport: { max: 5, windowMs: 60 * 60_000 },
  privacyRequest: { max: 5, windowMs: 60 * 60_000 },
  // Store chat: messages sent and widget refreshes (it polls every few seconds while open)
  chatSend: { max: 30, windowMs: 10 * 60_000 },
  chatPoll: { max: 40, windowMs: 60_000 },
  // Developer API, per key (src/lib/apiKeys.ts)
  api: { max: 120, windowMs: 60_000 },
} as const;

/**
 * For server actions (no Request object): counts a hit for `key` (e.g. the customer's id) on
 * `route`. Returns 0 when allowed, else seconds to wait. Same on/off rules as limitRequest.
 */
export function limitKey(route: keyof typeof LIMITS, key: string): number {
  const flag = process.env.RATE_LIMIT;
  if (flag === "off" || (process.env.NODE_ENV !== "production" && flag !== "on")) return 0;
  const { max, windowMs } = LIMITS[route];
  return hit(`${route}:${key}`, max, windowMs);
}

/**
 * For API routes: `const limited = limitRequest(req, "orders"); if (limited) return limited;`
 * Returns a 429 JSON response with Retry-After when the caller is over the limit.
 * On in production; in development (where every request comes from "local") only when
 * RATE_LIMIT=on. RATE_LIMIT=off turns it off everywhere (e.g. behind a WAF that does this).
 */
export function limitRequest(req: Request, route: keyof typeof LIMITS): NextResponse | null {
  const flag = process.env.RATE_LIMIT;
  if (flag === "off" || (process.env.NODE_ENV !== "production" && flag !== "on")) return null;
  const { max, windowMs } = LIMITS[route];
  const wait = hit(`${route}:${clientIp(req.headers)}`, max, windowMs);
  if (!wait) return null;
  const mins = Math.ceil(wait / 60);
  return NextResponse.json(
    { error: `Too many requests. Please wait ${wait < 60 ? `${wait} seconds` : `${mins} minute${mins > 1 ? "s" : ""}`} and try again.` },
    { status: 429, headers: { "Retry-After": String(wait) } },
  );
}
