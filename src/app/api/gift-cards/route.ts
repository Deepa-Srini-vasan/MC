import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/core/db";
import { readSession, normalisePhone } from "@/lib/auth/auth";
import { limitRequest } from "@/lib/core/rateLimit";
import { razorpayEnabled, testPaymentsEnabled } from "@/lib/payments/payments";
import { checkAmount, cleanLine, createPendingGiftCard } from "@/lib/payments/giftCards";

const schema = z.object({
  amountPaise: z.number().int(),
  recipientName: z.string().max(200),
  recipientPhone: z.string().max(20),
  fromName: z.string().max(200),
  message: z.string().max(1000).optional().nullable(),
  /** Deliver on this date (IST, YYYY-MM-DD) at 9 am; empty = now. */
  sendDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal("")),
});

/** Step 1 of buying a gift card: checks the details and creates an unpaid card. Payment follows. */
export async function POST(req: Request) {
  const limited = limitRequest(req, "giftCards");
  if (limited) return limited;
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "Please log in to buy a gift card", code: "gift_card_login_to_buy" }, { status: 401 });
  const me = await db.user.findUnique({ where: { id: session.uid }, select: { blocked: true, role: true } });
  if (!me || me.blocked || me.role !== "CUSTOMER") return NextResponse.json({ error: "This account can't buy gift cards. Please contact support.", code: "gift_card_buy_blocked" }, { status: 403 });
  if (!razorpayEnabled() && !testPaymentsEnabled()) return NextResponse.json({ error: "Online payment is not set up. Please contact support.", code: "online_payment_not_setup" }, { status: 503 });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please check the gift card details", code: "gift_card_check_details" }, { status: 400 });
  const d = parsed.data;
  const amountError = checkAmount(d.amountPaise);
  if (amountError) return NextResponse.json({ error: amountError }, { status: 400 });
  const recipientName = cleanLine(d.recipientName, 60);
  if (recipientName.length < 2) return NextResponse.json({ error: "Enter the recipient's name", code: "gift_card_recipient_name" }, { status: 400 });
  const recipientPhone = normalisePhone(d.recipientPhone);
  if (!recipientPhone) return NextResponse.json({ error: "Enter the recipient's 10-digit mobile number", code: "gift_card_recipient_phone" }, { status: 400 });
  const fromName = cleanLine(d.fromName, 60);
  if (fromName.length < 2) return NextResponse.json({ error: "Enter who the gift is from", code: "gift_card_from_required" }, { status: 400 });
  const message = cleanLine(d.message, 200) || null;
  if ((d.message ?? "").trim().length > 200) return NextResponse.json({ error: "Keep the message to 200 characters", code: "gift_card_message_too_long" }, { status: 400 });

  let sendAt: Date | null = null;
  if (d.sendDate) {
    const at = new Date(`${d.sendDate}T09:00:00+05:30`);
    if (Number.isNaN(+at)) return NextResponse.json({ error: "Choose a valid delivery date", code: "gift_card_date_invalid" }, { status: 400 });
    const todayIst = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
    if (d.sendDate < todayIst) return NextResponse.json({ error: "Choose today or a later date", code: "gift_card_date_past" }, { status: 400 });
    if (+at > Date.now() + 366 * 86400_000) return NextResponse.json({ error: "Choose a date within the next year", code: "gift_card_date_too_far" }, { status: 400 });
    // Today (or 9 am already passed) means send as soon as it's paid.
    sendAt = +at > Date.now() ? at : null;
  }

  const card = await createPendingGiftCard({ buyerId: session.uid, amountPaise: d.amountPaise, recipientName, recipientPhone, fromName, message, sendAt });
  return NextResponse.json({ ok: true, id: card.id, amountPaise: card.amountPaise, mode: razorpayEnabled() ? "razorpay" : "test" }, { headers: { "Cache-Control": "no-store" } });
}
