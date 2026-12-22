import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { readSession } from "@/lib/auth/auth";
import { clientIp, limitRequest } from "@/lib/core/rateLimit";
import { redeemGiftCard } from "@/lib/payments/giftCards";
import { walletBalance } from "@/lib/payments/wallet";

/** Adds a gift card to the logged-in customer's wallet. Wrong codes lock redemption for 15 minutes after 5 tries. */
export async function POST(req: Request) {
  const limited = limitRequest(req, "giftCardRedeem");
  if (limited) return limited;
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "Please log in to add a gift card", code: "gift_card_login_to_redeem" }, { status: 401 });
  const me = await db.user.findUnique({ where: { id: session.uid }, select: { blocked: true, role: true } });
  if (!me || me.blocked || me.role !== "CUSTOMER") return NextResponse.json({ error: "This account can't redeem gift cards. Please contact support.", code: "gift_card_redeem_blocked" }, { status: 403 });
  const { code } = await req.json().catch(() => ({}));
  const r = await redeemGiftCard(String(code ?? "").slice(0, 40), session.uid, clientIp(req.headers));
  if (!r.ok) return NextResponse.json({ error: r.error, locked: !!r.locked }, { status: r.locked ? 429 : 400 });
  return NextResponse.json({ ok: true, amountPaise: r.amountPaise, last4: r.last4, balancePaise: await walletBalance(session.uid) });
}
