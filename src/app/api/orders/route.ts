import { NextResponse } from "next/server";
import { checkOtp, maskPhone } from "@/lib/auth/otp";
import { codOtpNeeded, COD_OTP_PURPOSE } from "@/lib/orders/codOtp";
import { z } from "zod";
import { db } from "@/lib/core/db";
import { readSession, normalisePhone } from "@/lib/auth/auth";
import { quoteCart } from "@/lib/catalog/pricing";
import { getSettings } from "@/lib/core/settings";
import { checkPincode, INDIAN_STATES } from "@/lib/shipping/shipping";
import { createOrder, expireStaleOrders } from "@/lib/orders/orders";
import { markCartOrdered } from "@/lib/orders/cartRecovery";
import { scoreCod, COD_MESSAGES } from "@/lib/orders/codRisk";
import { rupees } from "@/lib/core/money";
import { limitRequest } from "@/lib/core/rateLimit";
import { orderAttributionFromCookie } from "@/lib/marketing/utmCookie";
import { localModeFor, SlotError } from "@/lib/shipping/localBooking";
import { recentSimilarOrder } from "@/lib/orders/orderTags";
import { guestOrderIds, rememberGuestOrder } from "@/lib/orders/guestOrders";

const schema = z.object({
  lines: z.array(z.object({ variantId: z.string(), qty: z.number().int().min(1).max(50), bundleId: z.string().max(40).optional().nullable(), bundleKey: z.string().max(40).optional().nullable() })).min(1).max(50),
  couponCode: z.string().max(30).optional().nullable(),
  paymentMethod: z.enum(["ONLINE", "COD"]),
  /** Optional: defaults to the name on the account, then the delivery name. */
  name: z.string().trim().max(80).optional().nullable(),
  email: z.string().trim().email("Enter a valid email, or leave it blank").max(120).optional().or(z.literal("")),
  address: z.object({
    name: z.string().trim().min(2, "Enter the name of the person receiving the order").max(80),
    phone: z.string().max(20),
    line1: z.string().trim().min(5, "Enter the house / flat number and street").max(160),
    line2: z.string().trim().max(160).optional().nullable(),
    city: z.string().trim().min(2, "Enter the city or town").max(60),
    state: z.string().refine((s) => INDIAN_STATES.includes(s), "Choose a state"),
    pincode: z.string().regex(/^[1-9]\d{5}$/, "Enter a valid 6-digit pincode"),
  }),
  gstin: z.string().trim().toUpperCase().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, "GSTIN format is not valid").optional().or(z.literal("")),
  saveAddress: z.boolean().optional(),
  redeemPoints: z.number().int().min(0).max(100000).optional(),
  /** Pay with store wallet money first; the rest online or in cash. */
  useWallet: z.boolean().optional(),
  /** The customer saw and accepted "pay a small advance now, the rest on delivery". */
  codAdvance: z.boolean().optional(),
  /** "This is a gift": wrap (fee from settings), a short plain-text message card, and who it's from. */
  gift: z.object({
    wrap: z.boolean(),
    message: z.string().max(400).optional().nullable(),
    from: z.string().max(200).optional().nullable(),
  }).optional().nullable(),
  /** Local delivery slot (only when our own riders deliver to this pincode): IST date + slot id. */
  express: z.boolean().optional(),
  slot: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), slotId: z.string().min(1).max(40) }).optional().nullable(),
  /** The customer saw "you placed a similar order a few minutes ago" and wants another one anyway. */
  confirmSimilar: z.boolean().optional(),
  /** Code sent to the delivery number for a high-value COD order (Settings → COD code above). */
  codOtp: z.string().regex(/^\d{6}$/).optional(),
  /** Guest checkout (no login): online payment only. contactPhone is the shopper's own mobile for order updates. */
  guest: z.boolean().optional(),
  contactPhone: z.string().max(20).optional().nullable(),
});

const GUEST_LOGIN_MSG = "This mobile number already has an account. Please log in with a one-time code to place your order.";

/** Plain text only: no control characters, at most 6 lines, trimmed. Returns null when empty. */
function cleanText(raw: string | null | undefined, max: number, multiline: boolean) {
  if (!raw) return null;
  // Drop control and bidi-override characters (keep ZWJ/ZWNJ: Indic scripts and emoji need them).
   
  let t = raw.normalize("NFC").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F\u200B\u202A-\u202E\u2066-\u2069]/g, "");
  t = multiline ? t.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).join("\n").replace(/\n{2,}/g, "\n").split("\n").slice(0, 6).join("\n") : t.replace(/\s+/g, " ");
  t = t.trim();
  return t ? (t.length > max ? null : t) : null;
}

export async function POST(req: Request) {
  const limited = limitRequest(req, "orders");
  if (limited) return limited;
  await expireStaleOrders().catch((e) => console.error("expireStaleOrders failed", e));
  const session = await readSession();
  const body = await req.json().catch(() => null);
  // Guest checkout: allowed without login, but only paid online (COD needs a verified mobile number).
  const isGuest = !session && body?.guest === true;
  if (!session && !isGuest) return NextResponse.json({ error: "Please log in to place your order", code: "login_to_order" }, { status: 401 });
  if (isGuest && !(await getSettings()).guestCheckoutOn) return NextResponse.json({ error: "Please log in with your mobile number to place your order", code: "login_to_order" }, { status: 401 });
  if (session && (await db.user.findUnique({ where: { id: session.uid }, select: { blocked: true } }))?.blocked) {
    return NextResponse.json({ error: "This account is on hold. Please contact support.", code: "account_on_hold" }, { status: 403 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return NextResponse.json({ error: first?.message ?? "Please check your details" }, { status: 400 });
  }
  const d = parsed.data;
  const giftMessage = d.gift ? cleanText(d.gift.message, 200, true) : null;
  const giftFromRaw = d.gift ? cleanText(d.gift.from, 60, false) : null;
  if (d.gift?.message?.trim() && !giftMessage) return NextResponse.json({ error: "Keep the gift message to 200 characters", code: "gift_message_too_long" }, { status: 400 });
  if (d.gift?.from?.trim() && !giftFromRaw) return NextResponse.json({ error: "Keep the “From” name to 60 characters", code: "gift_from_too_long" }, { status: 400 });
  const shipPhone = normalisePhone(d.address.phone);
  if (!shipPhone) return NextResponse.json({ error: "Enter a valid 10-digit mobile number for delivery", code: "delivery_phone_invalid" }, { status: 400 });

  // Who the order belongs to: the logged-in customer, or for a guest the account for their mobile number
  // (made now if there isn't one), so the order shows in their account when they log in later.
  let uid: string;
  if (session) uid = session.uid;
  else {
    if (d.paymentMethod !== "ONLINE") return NextResponse.json({ error: "Cash on delivery needs you to log in with your mobile number. As a guest, please pay online.", code: "guest_prepaid_only" }, { status: 400 });
    if (d.useWallet || (d.redeemPoints ?? 0) > 0) return NextResponse.json({ error: "Log in to use your wallet or points.", code: "guest_no_wallet" }, { status: 400 });
    const contact = normalisePhone(d.contactPhone ?? "");
    if (!contact) return NextResponse.json({ error: "Enter your 10-digit mobile number for order updates", code: "guest_phone_invalid" }, { status: 400 });
    const existing = await db.user.findUnique({ where: { phone: contact }, select: { id: true, role: true, blocked: true, business: { select: { id: true } }, membership: { select: { id: true } } } });
    // Staff, business and on-hold accounts never take guest orders: they log in.
    if (existing && (existing.role !== "CUSTOMER" || existing.blocked || existing.business || existing.membership)) {
      return NextResponse.json({ error: GUEST_LOGIN_MSG, code: "guest_use_login" }, { status: 409 });
    }
    // A new account for an unverified number gets no offers until the person agrees (they may not be who typed it).
    uid = existing?.id ?? (await db.user.upsert({
      where: { phone: contact },
      update: {},
      create: { phone: contact, name: (d.name && d.name.length >= 2 ? d.name : d.gift ? null : d.address.name) ?? null, email: d.email || null, marketingOptOut: true },
      select: { id: true },
    })).id;
  }

  const pin = await checkPincode(d.address.pincode);
  if (!pin.serviceable) return NextResponse.json({ error: "We don't deliver to this pincode yet", code: "pincode_not_serviceable" }, { status: 400 });

  // Local delivery: our own riders deliver to this pincode and a slot is still open. The slot itself is
  // re-checked (open, before cut-off, not full) inside the order transaction.
  const local = await localModeFor(d.address.pincode);
  if (local && !d.slot) return NextResponse.json({ error: "Pick a delivery time", code: "slot_required" }, { status: 400 });
  if (!local && d.slot) return NextResponse.json({ error: "Delivery times have changed. Please check your order again.", code: "slots_changed" }, { status: 409 });

  const quote = await quoteCart(d.lines, {
    couponCode: d.couponCode, paymentMethod: d.paymentMethod, codAllowedForPincode: pin.codAllowed,
    userId: uid, guest: isGuest, redeemPoints: d.redeemPoints ?? 0, prepaidDiscount: true, giftWrap: !!d.gift?.wrap,
    useWallet: !!d.useWallet, localDelivery: local, express: !local && !!d.express,
    destination: { pincode: d.address.pincode, state: d.address.state },
  });
  // Wallet money is a payment, not a discount. When it covers everything the order is prepaid from the wallet.
  const walletPaise = quote.wallet?.usedPaise ?? 0;
  const payablePaise = quote.totalPaise - walletPaise;
  // Discounts cover everything (no wallet needed): nothing to collect, so it is a prepaid order (createOrder confirms it at once).
  const method = quote.wallet?.coversAll ? "WALLET" : quote.totalPaise === 0 ? "ONLINE" : d.paymentMethod;
  if (method === "COD" && !pin.codAllowed) return NextResponse.json({ error: "Cash on delivery is not available for this pincode", code: "cod_unavailable_pincode" }, { status: 400 });
  if (quote.lines.length === 0) return NextResponse.json({ error: "Your cart is empty", code: "cart_empty" }, { status: 400 });
  if (quote.subtotalPaise < quote.minOrderPaise)
    return NextResponse.json({ error: `The minimum order is ${rupees(quote.minOrderPaise)}. Please add items worth ${rupees(quote.minOrderPaise - quote.subtotalPaise)} more.`, code: "below_min_order" }, { status: 400 });
  if (quote.problems.length) return NextResponse.json({ error: quote.problems.join(". "), quote }, { status: 409 });
  if (d.couponCode && quote.couponError) return NextResponse.json({ error: quote.couponError }, { status: 400 });
  if (method === "COD" && !quote.codAllowed) return NextResponse.json({ error: "Cash on delivery is not available for this order value", code: "cod_unavailable_value" }, { status: 400 });

  // COD risk check, always on the server: COD may be unavailable, or need a small advance paid online.
  // It looks at the cash the courier would collect (the total less wallet money used).
  const risk = method === "COD"
    ? await scoreCod({ userId: uid, phone: shipPhone, pincode: d.address.pincode, totalPaise: payablePaise, address: d.address })
    : null;
  if (risk?.blocked) return NextResponse.json({ error: COD_MESSAGES.blocked, code: "COD_UNAVAILABLE" }, { status: 400 });
  if (risk?.advanceRequired && !d.codAdvance) {
    return NextResponse.json({
      error: `${COD_MESSAGES.advance} Please pay ${rupees(risk.advancePaise)} now to confirm, and ${rupees(payablePaise - risk.advancePaise)} on delivery.`,
      code: "ADVANCE_REQUIRED", advancePaise: risk.advancePaise,
    }, { status: 409 });
  }
  const codAdvancePaise = risk?.advanceRequired ? risk.advancePaise : 0;

  // A near-identical order from this customer in the last 10 minutes (double tap, back button, "did it go through?"):
  // ask before placing a second one (and before the COD code below, which works only once). Staff still see a "Possible duplicate" flag if they go ahead.
  if (!d.confirmSimilar) {
    const similar = await recentSimilarOrder(uid, shipPhone, d.address.pincode, quote.lines.map((l) => ({ variantId: l.variantId, qty: l.qty })), isGuest ? await guestOrderIds() : undefined);
    if (similar) {
      return NextResponse.json({
        error: `You placed a similar order ${similar.number} ${similar.minutes} min ago. Place another?`,
        code: "similar_order", number: similar.number, minutes: similar.minutes,
      }, { status: 409 });
    }
  }

  // High-value COD: confirm the delivery number with a one-time code (skipped when it is the account's own
  // number, already confirmed at login). Cuts fake and prank COD orders that come back unpaid.
  if (method === "COD") {
    const otpAbove = (await getSettings()).codOtpAbovePaise;
    const account = await db.user.findUnique({ where: { id: uid }, select: { phone: true } });
    if (codOtpNeeded(payablePaise, otpAbove, shipPhone, account?.phone)) {
      if (!d.codOtp) return NextResponse.json({ error: `Please confirm the delivery number ${maskPhone(shipPhone)} with the code we send to it.`, code: "COD_OTP_REQUIRED", phone: maskPhone(shipPhone) }, { status: 409 });
      const ok = await checkOtp(shipPhone, COD_OTP_PURPOSE, d.codOtp);
      if (!ok.ok) return NextResponse.json({ error: ok.error, code: ok.code }, { status: ok.status });
    }
  }

  // Name is optional at checkout. Never overwrite a saved name with the delivery name (on gifts that's the recipient).
  // Nor use a guest's typed number to look up that account's name (it would be printed on the gift card).
  const me = session ? await db.user.findUnique({ where: { id: uid }, select: { name: true } }) : null;
  const customerName = (d.name && d.name.length >= 2 ? d.name : null) ?? me?.name ?? (d.gift ? null : d.address.name);
  // A guest never changes an existing account's name, email or saved addresses (the number isn't verified).
  if (session) await db.user.update({ where: { id: uid }, data: { ...(customerName && customerName !== me?.name ? { name: customerName } : {}), ...(d.email ? { email: d.email } : {}) } });
  if (d.saveAddress && session) {
    const exists = await db.address.findFirst({ where: { userId: uid, line1: d.address.line1, pincode: d.address.pincode } });
    if (!exists) await db.address.create({ data: { ...d.address, phone: shipPhone, line2: d.address.line2 || null, userId: uid, isDefault: !(await db.address.count({ where: { userId: uid, isDefault: true } })) } });
  }

  if (quote.referral && session) await db.user.update({ where: { id: uid }, data: { referredById: quote.referral.referrerId } });

  try {
    const order = await createOrder(uid, quote, { ...d.address, phone: shipPhone, gstin: d.gstin || null }, method, undefined, {
      codAdvancePaise, risk: risk ? { score: risk.score, flags: risk.flags } : undefined, walletPaise,
      utm: await orderAttributionFromCookie(),
      // A gift always has a sender on the card: the "From" name, else the customer's name.
      gift: d.gift ? { message: giftMessage, from: giftFromRaw ?? customerName ?? me?.name ?? "A friend" } : undefined,
      local: local && d.slot ? d.slot : undefined,
      express: !!quote.express,
    });
    await markCartOrdered(uid, order.id);
    if (isGuest) await rememberGuestOrder(order.id);
    const pay = (method === "ONLINE" && payablePaise > 0) || codAdvancePaise > 0;
    return NextResponse.json({ ok: true, number: order.number, id: order.id, next: pay ? `/pay/${order.number}` : `/order/${order.number}` });
  } catch (e) {
    if (e instanceof SlotError) {
      return e.problem === "FULL"
        ? NextResponse.json({ error: "That delivery time just filled up. Please pick another.", code: "slot_full" }, { status: 409 })
        : NextResponse.json({ error: "That delivery time is no longer available. Please pick another.", code: "slot_closed" }, { status: 409 });
    }
    if (e instanceof Error && e.message === "OUT_OF_STOCK") return NextResponse.json({ error: "An item just went out of stock. Please review your cart.", code: "out_of_stock_now" }, { status: 409 });
    if (e instanceof Error && e.message === "OFFER_CHANGED") return NextResponse.json({ error: "An offer on your cart has just ended. Please review your order.", code: "offer_changed" }, { status: 409 });
    if (e instanceof Error && e.message === "COUPON_CHANGED") return NextResponse.json({ error: "Your coupon has just ended or reached its limit. Please review your order.", code: "coupon_changed" }, { status: 409 });
    if (e instanceof Error && e.message === "POINTS_CHANGED") return NextResponse.json({ error: "Your points balance changed. Please review your order.", code: "points_changed" }, { status: 409 });
    if (e instanceof Error && e.message === "WALLET_INSUFFICIENT") return NextResponse.json({ error: "Your wallet balance changed. Please review your order.", code: "wallet_changed" }, { status: 409 });
    throw e;
  }
}
