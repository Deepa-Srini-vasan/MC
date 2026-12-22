import { NextResponse } from "next/server";
import { verifyCashfreeSignature } from "@/lib/payments/gatewayRules";
import { confirmCashfreeOrder } from "@/lib/payments/cashfree";

/**
 * Cashfree payment webhook (set it in the Cashfree dashboard: Developers → Webhooks, version 2023-08-01).
 * Signed with the secret key. A success event makes us re-check the order with Cashfree's API before
 * confirming it, so a forged or replayed body can't mark anything paid.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  const ok = verifyCashfreeSignature(raw, req.headers.get("x-webhook-timestamp") ?? "", req.headers.get("x-webhook-signature") ?? "", process.env.CASHFREE_SECRET_KEY ?? "");
  if (!ok) return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  let evt: { type?: string; data?: { order?: { order_id?: string } } } = {};
  try {
    evt = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Bad body" }, { status: 400 });
  }
  const id = evt.data?.order?.order_id;
  if (evt.type === "PAYMENT_SUCCESS_WEBHOOK" && id) {
    const r = await confirmCashfreeOrder(id);
    // Cashfree retries on errors; only a temporary failure to reach its API should ask for a retry.
    if (!r.ok && r.reason === "error") return NextResponse.json({ error: "Try again" }, { status: 503 });
  }
  return NextResponse.json({ ok: true });
}
