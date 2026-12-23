import { NextResponse } from "next/server";
import { z } from "zod";
import { readSession, normalisePhone } from "@/lib/auth/auth";
import { db } from "@/lib/core/db";
import { quoteCart } from "@/lib/catalog/pricing";
import { checkPincode } from "@/lib/shipping/shipping";
import { scoreCod, COD_MESSAGES } from "@/lib/orders/codRisk";
import { limitRequest } from "@/lib/core/rateLimit";
import { localModeFor } from "@/lib/shipping/localBooking";

const schema = z.object({
  lines: z.array(z.object({ variantId: z.string(), qty: z.number().int().min(1).max(50), bundleId: z.string().max(40).optional().nullable(), bundleKey: z.string().max(40).optional().nullable() })).min(1).max(50),
  couponCode: z.string().max(30).optional().nullable(),
  redeemPoints: z.number().int().min(0).max(1_000_000).optional(),
  giftWrap: z.boolean().optional(),
  useWallet: z.boolean().optional(),
  express: z.boolean().optional(),
  address: z.object({
    phone: z.string().max(20).optional(),
    line1: z.string().max(160),
    line2: z.string().max(160).optional().nullable(),
    pincode: z.string().regex(/^[1-9]\d{5}$/),
    state: z.string().max(60).optional(),
  }),
});

/**
 * Checkout asks this once the delivery address is complete: is cash on delivery available for this
 * order, and does it need a small advance? Only the decision is returned, never the score or reasons.
 * /api/orders repeats the same check before placing the order.
 */
export async function POST(req: Request) {
  const limited = limitRequest(req, "codCheck");
  if (limited) return limited;
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "Please log in", code: "login_required" }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Address is not complete yet", code: "address_incomplete" }, { status: 400 });
  const d = parsed.data;

  const pin = await checkPincode(d.address.pincode);
  const local = await localModeFor(d.address.pincode);
  const quote = await quoteCart(d.lines, {
    couponCode: d.couponCode, paymentMethod: "COD", codAllowedForPincode: pin.codAllowed,
    userId: session.uid, redeemPoints: d.redeemPoints ?? 0, prepaidDiscount: true, giftWrap: !!d.giftWrap, useWallet: !!d.useWallet,
    // Priced exactly like /api/orders (express fee included), so the advance shown is the advance charged.
    localDelivery: local, express: !local && !!d.express,
    destination: { pincode: d.address.pincode, state: d.address.state ?? null },
  });
  // Cash to collect: the total less any store wallet money used.
  const payable = quote.totalPaise - (quote.wallet?.usedPaise ?? 0);
  const prepaidSavingsPaise = quote.codFeePaise + (quote.prepaidOfferPaise ?? 0);
  if (!pin.serviceable || !quote.codAllowed) {
    return NextResponse.json({ available: false, advanceRequired: false, advancePaise: 0, balancePaise: 0, totalPaise: quote.totalPaise, prepaidSavingsPaise, message: "Cash on delivery isn't available for this pincode or order value." });
  }
  const phone = normalisePhone(d.address.phone ?? "") ?? (await db.user.findUnique({ where: { id: session.uid }, select: { phone: true } }))?.phone ?? "";
  const r = await scoreCod({ userId: session.uid, phone, pincode: d.address.pincode, totalPaise: payable, address: d.address });
  return NextResponse.json({
    available: !r.blocked,
    advanceRequired: r.advanceRequired,
    advancePaise: r.advancePaise,
    balancePaise: r.advanceRequired ? payable - r.advancePaise : payable,
    totalPaise: quote.totalPaise,
    prepaidSavingsPaise,
    message: r.blocked ? COD_MESSAGES.blocked : r.advanceRequired ? COD_MESSAGES.advance : null,
  });
}
