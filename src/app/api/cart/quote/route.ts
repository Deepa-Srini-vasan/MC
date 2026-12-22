import { NextResponse } from "next/server";
import { quoteCart } from "@/lib/catalog/pricing";
import { checkPincode } from "@/lib/shipping/shipping";
import { readSession } from "@/lib/auth/auth";
import { getSettings } from "@/lib/core/settings";
import { limitRequest } from "@/lib/core/rateLimit";
import { localModeFor } from "@/lib/shipping/localBooking";

export async function POST(req: Request) {
  const limited = limitRequest(req, "cartQuote");
  if (limited) return limited;
  const body = await req.json().catch(() => ({}));
  const lines = Array.isArray(body.lines) ? body.lines.slice(0, 50) : [];
  const session = await readSession();
  const pin = typeof body.pincode === "string" && /^\d{6}$/.test(body.pincode) ? await checkPincode(body.pincode) : null;
  const quote = await quoteCart(lines, {
    couponCode: typeof body.couponCode === "string" ? body.couponCode : null,
    paymentMethod: body.paymentMethod === "COD" ? "COD" : "ONLINE",
    codAllowedForPincode: pin ? pin.codAllowed : true,
    userId: session?.uid ?? null,
    // Guest checkout prices the cart the way the order will be priced (src/lib/catalog/pricing.ts `guest`).
    guest: !session && body.checkout === true && body.guest === true,
    redeemPoints: body.subscribe ? 0 : Number(body.redeemPoints) || 0,
    subscriptionDiscountPct: body.subscribe ? (await getSettings()).subscriptionDiscountPct : 0,
    prepaidDiscount: body.checkout === true && !body.subscribe,
    giftWrap: body.checkout === true && !body.subscribe && body.giftWrap === true,
    useWallet: body.checkout === true && !body.subscribe && body.useWallet === true,
    // Our own riders deliver to this pincode (checkout only; subscriptions always go by courier).
    destination: pin ? { pincode: body.pincode, state: typeof body.state === "string" ? body.state.slice(0, 60) : null } : null,
    localDelivery: body.checkout === true && !body.subscribe && pin?.serviceable ? await localModeFor(body.pincode) : false,
    express: body.checkout === true && !body.subscribe && body.express === true,
  });
  return NextResponse.json(quote);
}
