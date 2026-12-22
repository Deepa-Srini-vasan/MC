import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { readSession } from "@/lib/auth/auth";
import { testPaymentsEnabled } from "@/lib/payments/payments";
import { activateGiftCard } from "@/lib/payments/giftCards";

/** Local development only: simulates the gateway for a gift card purchase. */
export async function POST(req: Request) {
  if (!testPaymentsEnabled()) return NextResponse.json({ error: "Test payments are disabled", code: "test_payments_disabled" }, { status: 404 });
  const s = await readSession();
  const { id, outcome } = await req.json().catch(() => ({}));
  const card = s ? await db.giftCard.findFirst({ where: { id: String(id ?? ""), buyerId: s.uid } }) : null;
  if (!card) return NextResponse.json({ error: "Gift card not found", code: "gift_card_not_found" }, { status: 404 });
  if (outcome !== "success") return NextResponse.json({ ok: false, error: "Payment failed. No money was taken. You can try again.", code: "payment_failed" });
  const { card: active, code } = await activateGiftCard(card.id, `test_gc_${Date.now()}`, "TEST");
  return NextResponse.json(
    { ok: true, status: active?.status, last4: active?.last4, code, scheduledFor: active?.sentAt ? null : active?.sendAt },
    { headers: { "Cache-Control": "no-store" } },
  );
}
