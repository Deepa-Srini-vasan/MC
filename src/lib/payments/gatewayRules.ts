import crypto from "node:crypto";

/**
 * Online payment gateways (pure rules; tested by src/lib/payments/gateways.test.ts). The store can take online
 * payments through Razorpay and/or Cashfree, whichever have keys in .env. Settings → "Payment gateway"
 * picks which one customers get first; "Let customers choose" shows both. If the first one can't open
 * a payment (outage, bad keys), the pay page offers the other.
 */

export const GATEWAYS = {
  RAZORPAY: { label: "Razorpay", env: ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET"], webhook: "/api/payments/razorpay/webhook" },
  CASHFREE: { label: "Cashfree", env: ["CASHFREE_APP_ID", "CASHFREE_SECRET_KEY"], webhook: "/api/payments/cashfree/webhook" },
} as const;
export type GatewayId = keyof typeof GATEWAYS;
export const GATEWAY_IDS = Object.keys(GATEWAYS) as GatewayId[];
export const isGatewayId = (v: unknown): v is GatewayId => typeof v === "string" && v in GATEWAYS;

/** Setting paymentGateway: 0 = Razorpay first, 1 = Cashfree first. */
export const PREFERRED_BY_SETTING: Record<number, GatewayId> = { 0: "RAZORPAY", 1: "CASHFREE" };

/** Configured gateways in the order customers should get them. */
export function gatewayOrder(configured: GatewayId[], preferredSetting: number): GatewayId[] {
  const first = PREFERRED_BY_SETTING[preferredSetting] ?? "RAZORPAY";
  return [...configured].sort((a, b) => (a === first ? -1 : b === first ? 1 : GATEWAY_IDS.indexOf(a) - GATEWAY_IDS.indexOf(b)));
}

/** Which gateways the pay page shows: all configured ones when customers may choose, else just the first. */
export function shownGateways(ordered: GatewayId[], letChoose: boolean): GatewayId[] {
  return letChoose ? ordered : ordered.slice(0, 1);
}

/** The gateway clearly refused a refund, so no money moved. Any other error means the outcome isn't known. */
export class RefundRefused extends Error {}

/* ---------------- Cashfree ---------------- */

/** Cashfree amounts are rupees with 2 decimals. */
export const cfAmount = (paise: number) => Math.round(paise) / 100;
export const paiseFromCf = (rupees: number | string) => Math.round(Number(rupees) * 100);

/** Our id for a Cashfree order (unique per attempt; letters, digits, - and _ only, ≤ 45 chars). */
export function cashfreeOrderIdFor(orderNumber: string, nonce = crypto.randomBytes(3).toString("hex")): string {
  return `${orderNumber.replace(/[^A-Za-z0-9_-]/g, "")}-cf${nonce}`.slice(0, 45);
}
export const CF_ORDER_ID_RE = /^[A-Za-z0-9_-]{1,45}$/;

/**
 * The store order number inside one of our Cashfree order ids, or null. Every visit to the pay page makes a new
 * Cashfree order and only the latest is saved on the order, so a payment on an earlier one is found this way.
 */
export const orderNumberFromCf = (cashfreeOrderId: string) => /^(.+)-cf[0-9a-f]{6}$/.exec(cashfreeOrderId)?.[1] ?? null;

/** Cashfree customer ids: letters, digits, - and _ only. */
export const cfCustomerId = (userId: string) => userId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 50) || "guest";

/** Indian mobile for Cashfree: last 10 digits. */
export const cfPhone = (phone: string) => phone.replace(/\D/g, "").slice(-10);

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Cashfree webhook signature: base64(HMAC-SHA256(timestamp + raw body, secret key)). Rejects stale timestamps. */
export function verifyCashfreeSignature(rawBody: string, timestamp: string, signature: string, secret: string, now = Date.now()): boolean {
  if (!secret || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  // Cashfree sends milliseconds; allow either and a 15-minute window against replays.
  const ms = ts > 1e12 ? ts : ts * 1000;
  if (!Number.isFinite(ms) || Math.abs(now - ms) > 15 * 60_000) return false;
  const expected = crypto.createHmac("sha256", secret).update(timestamp + rawBody).digest("base64");
  return safeEqual(expected, signature);
}

/** A successful Cashfree payment for exactly the amount due (from GET /orders/{id}/payments). */
export function successfulCfPayment(payments: { cf_payment_id?: string | number; payment_status?: string; payment_amount?: number | string; payment_group?: string }[], duePaise: number) {
  const p = payments.find((x) => x.payment_status === "SUCCESS" && paiseFromCf(x.payment_amount ?? 0) === duePaise && x.cf_payment_id != null);
  return p ? { paymentId: String(p.cf_payment_id), method: p.payment_group ?? null } : null;
}

