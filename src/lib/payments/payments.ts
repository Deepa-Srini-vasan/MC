import crypto from "node:crypto";

import type { GatewayId } from "@/lib/payments/gatewayRules";

/**
 * Payment gateways. With Razorpay and/or Cashfree keys in .env the store takes online payments through
 * them (which goes first: Settings → Payment gateway; see gatewayRules.ts and cashfree.ts).
 * With no keys at all (local development only) it uses a built-in test payment screen.
 */
export const razorpayEnabled = () => !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
export const cashfreeEnabled = () => !!(process.env.CASHFREE_APP_ID && process.env.CASHFREE_SECRET_KEY);
export const configuredGateways = (): GatewayId[] => [...(razorpayEnabled() ? ["RAZORPAY" as const] : []), ...(cashfreeEnabled() ? ["CASHFREE" as const] : [])];
export const testPaymentsEnabled = () => configuredGateways().length === 0 && process.env.NODE_ENV !== "production";

export async function createRazorpayOrder(amountPaise: number, receipt: string) {
  const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");
  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
    body: JSON.stringify({ amount: amountPaise, currency: "INR", receipt }),
  });
  if (!res.ok) throw new Error(`Razorpay order failed: ${res.status}`);
  return (await res.json()) as { id: string; amount: number };
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export function verifyCheckoutSignature(gatewayOrderId: string, paymentId: string, signature: string) {
  const expected = crypto
    .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET || "")
    .update(`${gatewayOrderId}|${paymentId}`)
    .digest("hex");
  return safeEqual(expected, signature);
}

export function verifyWebhookSignature(rawBody: string, signature: string) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  return safeEqual(expected, signature);
}
