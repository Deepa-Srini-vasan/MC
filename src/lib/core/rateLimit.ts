import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";

/**
 * Small in-memory sliding-window rate limiter, keyed by client IP + route.
 * NOTE: counts live in this server process only. With several instances (or serverless) each
 * keeps its own counts, so the real limit is max × instances. The login and OTP routes use
 * limitRequestShared / limitKeyShared, which count in the database when RATE_LIMIT_STORE=db (QA-159).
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

/**
 * Client IP for rate limits. Each proxy in front of the app adds the address it received the request
 * from to the end of X-Forwarded-For; anything before that the visitor can write themselves.
 * TRUSTED_PROXY_HOPS = how many proxies we run in front of the app (default 1, e.g. nginx or the host's
 * load balancer; 2 for a CDN in front of that). The address that many places from the end is the visitor.
 */
export function clientIp(headers: Headers, hops = trustedHops()) {
  const xff = headers.get("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
  // Fewer entries than proxies: the request skipped a proxy; take the first (outermost) one we have.
  const ip = xff.length ? xff[Math.max(0, xff.length - hops)] : null;
  return (ip || headers.get("x-real-ip") || "local").slice(0, 64);
}

function trustedHops() {
  const n = Number(process.env.TRUSTED_PROXY_HOPS ?? "1");
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : 1;
}

export const LIMITS = {
  otpSend: { max: 5, windowMs: 10 * 60_000 },
  newsletter: { max: 5, windowMs: 10 * 60_000 },
  otpVerify: { max: 15, windowMs: 10 * 60_000 },
  passwordLogin: { max: 10, windowMs: 10 * 60_000 },
  passwordSet: { max: 10, windowMs: 10 * 60_000 },
  orders: { max: 10, windowMs: 10 * 60_000 },
  cartQuote: { max: 120, windowMs: 60_000 },
  quickView: { max: 120, windowMs: 60_000 },
  searchSuggest: { max: 240, windowMs: 60_000 },
  codCheck: { max: 30, windowMs: 60_000 },
  // Live GSTIN lookups from the business sign-up form (each one is a paid call to the GST provider)
  gstinLookup: { max: 15, windowMs: 10 * 60_000 },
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
  // Developer API, per key (src/lib/auth/apiKeys.ts)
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

/* ---------- Shared counts (QA-159) ---------- */

const sharedOn = () => process.env.RATE_LIMIT_STORE === "db";
const enabled = () => {
  const flag = process.env.RATE_LIMIT;
  return !(flag === "off" || (process.env.NODE_ENV !== "production" && flag !== "on"));
};

/** Fixed-window count in the database: 0 when allowed, else seconds until the window ends. */
export async function hitShared(key: string, max: number, windowMs: number, now = Date.now()): Promise<number> {
  const window = Math.floor(now / windowMs);
  const expiresAt = new Date((window + 1) * windowMs);
  try {
    const row = await db.rateHit.upsert({ where: { key_window: { key, window } }, create: { key, window, expiresAt }, update: { count: { increment: 1 } }, select: { count: true } });
    if (Math.random() < 0.02) await db.rateHit.deleteMany({ where: { expiresAt: { lt: new Date(now) } } });
    return row.count > max ? Math.max(1, Math.ceil((expiresAt.getTime() - now) / 1000)) : 0;
  } catch (e) {
    console.error("shared rate limit failed; using this server's count", e);
    return hit(key, max, windowMs);
  }
}

function tooMany(wait: number) {
  const mins = Math.ceil(wait / 60);
  return NextResponse.json(
    { error: `Too many requests. Please wait ${wait < 60 ? `${wait} seconds` : `${mins} minute${mins > 1 ? "s" : ""}`} and try again.` },
    { status: 429, headers: { "Retry-After": String(wait) } },
  );
}

/** limitRequest for login and OTP routes: counts in the database with RATE_LIMIT_STORE=db, else in memory. */
export async function limitRequestShared(req: Request, route: keyof typeof LIMITS): Promise<NextResponse | null> {
  if (!enabled()) return null;
  const { max, windowMs } = LIMITS[route];
  const key = `${route}:${clientIp(req.headers)}`;
  const wait = sharedOn() ? await hitShared(key, max, windowMs) : hit(key, max, windowMs);
  return wait ? tooMany(wait) : null;
}

/** limitKey for login and OTP server actions, shared like limitRequestShared. */
export async function limitKeyShared(route: keyof typeof LIMITS, key: string): Promise<number> {
  if (!enabled()) return 0;
  const { max, windowMs } = LIMITS[route];
  return sharedOn() ? hitShared(`${route}:${key}`, max, windowMs) : hit(`${route}:${key}`, max, windowMs);
}

/** Staff login limiter (always on, like staffSecurity.rateLimit), shared with RATE_LIMIT_STORE=db. */
export async function staffLimitShared(key: string, max = 20, windowMs = 15 * 60_000): Promise<boolean> {
  return (sharedOn() ? await hitShared(`staff:${key}`, max, windowMs) : hit(`staff:${key}`, max, windowMs)) === 0;
}
