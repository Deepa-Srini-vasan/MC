/**
 * Developer API and webhooks: pure rules (no database; tested by src/lib/auth/apiRules.test.ts).
 * Keys look like nfz_<43 base64url chars>; only their SHA-256 is stored. Webhook deliveries are signed:
 * X-NFZ-Signature: sha256=HMAC_SHA256(secret, `${timestamp}.${body}`) with X-NFZ-Timestamp in Unix seconds.
 */
import crypto from "node:crypto";
import net from "node:net";

export const API_SCOPES = {
  "products:read": "Products, pack sizes and prices",
  "stock:read": "Stock per SKU",
  "orders:read": "Orders, including the customer's name, phone and delivery address",
} as const;
export type ApiScope = keyof typeof API_SCOPES;
export const isApiScope = (s: string): s is ApiScope => s in API_SCOPES;

export const WEBHOOK_EVENTS = {
  "order.created": "A new order is placed (website, B2B or staff-entered)",
  "order.status_changed": "An order moves to another status (confirmed, packed, shipped, delivered, cancelled…)",
} as const;
export type WebhookEvent = keyof typeof WEBHOOK_EVENTS;
export const isWebhookEvent = (s: string): s is WebhookEvent => s in WEBHOOK_EVENTS;

export const API_LIMITS = { maxKeys: 20, maxWebhooks: 10, nameMax: 60, pageMax: 100, pageDefault: 50, webhookTimeoutMs: 5000, webhookMaxFailures: 20, signatureToleranceSec: 300 } as const;

export const KEY_PREFIX = "nfz_";
export const KEY_RE = /^nfz_[A-Za-z0-9_-]{43}$/;

export const hashKey = (key: string) => crypto.createHash("sha256").update(key).digest("hex");

/** A new key: shown to staff once; store hash and prefix only. */
export function newApiKey(): { key: string; hash: string; prefix: string } {
  const key = `${KEY_PREFIX}${crypto.randomBytes(32).toString("base64url")}`;
  return { key, hash: hashKey(key), prefix: key.slice(0, 12) };
}

/** The key from "Authorization: Bearer nfz_…" (or X-API-Key), if it has the right shape. */
export function keyFromHeaders(h: Headers): string | null {
  const auth = h.get("authorization") ?? "";
  const m = /^Bearer\s+(\S+)$/i.exec(auth.trim());
  const k = (m?.[1] ?? h.get("x-api-key") ?? "").trim();
  return KEY_RE.test(k) ? k : null;
}

export const parseList = <T extends string>(text: string | null | undefined, ok: (s: string) => s is T): T[] =>
  [...new Set((text ?? "").split(",").map((s) => s.trim()).filter(ok))];

export const newWebhookSecret = () => `whsec_${crypto.randomBytes(24).toString("base64url")}`;

export function signPayload(secret: string, timestamp: number, body: string): string {
  return `sha256=${crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

/** What a receiver does: recompute the signature and compare in constant time, within 5 minutes. */
export function verifySignature(secret: string, timestamp: number, body: string, signature: string, nowSec = Math.floor(Date.now() / 1000)): boolean {
  if (!Number.isFinite(timestamp) || Math.abs(nowSec - timestamp) > API_LIMITS.signatureToleranceSec) return false;
  const want = Buffer.from(signPayload(secret, timestamp, body));
  const got = Buffer.from(signature);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

/** Addresses a webhook must never reach: loopback, private, link-local, carrier NAT, multicast, reserved. */
export function isPrivateAddress(ip: string): boolean {
  const v = net.isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (v === 6) {
    const x = ip.toLowerCase();
    if (x.startsWith("::ffff:")) return isPrivateAddress(x.slice(7));
    return x === "::" || x === "::1" || x.startsWith("fc") || x.startsWith("fd") || x.startsWith("fe8") || x.startsWith("fe9") || x.startsWith("fea") || x.startsWith("feb") || x.startsWith("ff");
  }
  return true;
}

/** Checks a webhook URL as typed (the address it resolves to is checked again on every delivery). */
export function webhookUrlProblem(raw: string, production: boolean): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return "Enter a full web address, e.g. https://example.com/hooks/orders."; }
  if (u.protocol !== "https:" && !(u.protocol === "http:" && !production)) return "The address must start with https://.";
  if (u.username || u.password) return "Don't put a username or password in the address; check the signature instead.";
  if (raw.length > 500) return "That address is too long.";
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (production && (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || (net.isIP(host) && isPrivateAddress(host)))) {
    return "That address points inside a private network. Use a public address.";
  }
  return null;
}

/** Cursor paging over (updatedAt, id), newest changes last so a client can resume where it stopped. */
export function encodeCursor(at: Date, id: string) { return Buffer.from(`${at.getTime()}|${id}`).toString("base64url"); }
export function decodeCursor(c: string | null): { at: Date; id: string } | null {
  if (!c || c.length > 100) return null;
  const [ms, id] = Buffer.from(c, "base64url").toString().split("|");
  const n = Number(ms);
  return Number.isFinite(n) && id && /^[a-z0-9]{10,40}$/i.test(id) ? { at: new Date(n), id } : null;
}

export function pageSize(raw: string | null): number {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n > 0 ? Math.min(API_LIMITS.pageMax, n) : API_LIMITS.pageDefault;
}
