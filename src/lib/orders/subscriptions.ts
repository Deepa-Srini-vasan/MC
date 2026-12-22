import type { Subscription, SubscriptionItem } from "@prisma/client";
import { db } from "@/lib/core/db";
import { quoteCart } from "@/lib/catalog/pricing";
import { createOrder, markPaid } from "@/lib/orders/orders";
import { notify } from "@/lib/messaging/notify";
import { razorpayEnabled, testPaymentsEnabled } from "@/lib/payments/payments";
import { autopayLive, createPlainOrder, createRecurringPayment, recurringPaymentBody } from "@/lib/payments/razorpayRecurring";
import { getSettings } from "@/lib/core/settings";
import { checkPincode } from "@/lib/shipping/shipping";

export const FREQUENCIES = [
  { days: 15, label: "Every 2 weeks" },
  { days: 30, label: "Every month" },
  { days: 45, label: "Every 6 weeks" },
  { days: 60, label: "Every 2 months" },
] as const;
export const frequencyLabel = (d: number) => FREQUENCIES.find((f) => f.days === d)?.label ?? `Every ${d} days`;

export const SUB_STATUS_LABEL: Record<string, string> = {
  ACTIVE: "Active",
  PAUSED: "Paused",
  CANCELLED: "Cancelled",
  PAYMENT_ISSUE: "Payment needed",
};

const DAY = 86400000;
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
const site = () => process.env.SITE_URL || "http://localhost:3000";

type Ship = { name: string; phone: string; line1: string; line2?: string | null; city: string; state: string; pincode: string };

/**
 * Starts a subscription. The first box is ordered now and paid online; paying it
 * also authorises UPI AutoPay / card mandate for renewals.
 */
export async function createSubscription(userId: string, items: { variantId: string; qty: number }[], frequencyDays: number, ship: Ship) {
  if (!FREQUENCIES.some((f) => f.days === frequencyDays)) throw new Error("Choose how often you want deliveries");
  const settings = await getSettings();
  const quote = await quoteCart(items, { paymentMethod: "ONLINE", subscriptionDiscountPct: settings.subscriptionDiscountPct, userId });
  if (!quote.lines.length) throw new Error("These items are out of stock right now");
  if (quote.problems.length) throw new Error(quote.problems.join(". "));

  const sub = await db.subscription.create({
    data: {
      userId,
      frequencyDays,
      discountPct: settings.subscriptionDiscountPct,
      nextRunAt: addDays(new Date(), frequencyDays),
      shipName: ship.name, shipPhone: ship.phone, shipLine1: ship.line1, shipLine2: ship.line2 || null,
      shipCity: ship.city, shipState: ship.state, shipPincode: ship.pincode,
      items: { create: quote.lines.map((l) => ({ variantId: l.variantId, qty: l.qty })) },
    },
  });
  let order;
  try {
    order = await createOrder(userId, quote, { ...ship, gstin: null }, "ONLINE", undefined, {
      subscriptionId: sub.id,
      note: `First delivery of subscription (${frequencyLabel(frequencyDays).toLowerCase()})`,
    });
  } catch (e) {
    // No first box (stock sold out meanwhile, an offer ran out…): don't leave a subscription that renews later.
    await db.subscription.delete({ where: { id: sub.id } }).catch(() => null);
    throw e;
  }
  return { subscription: sub, order };
}

/**
 * Charges a renewal using the customer's mandate.
 * Test mode simulates success. Real UPI AutoPay needs Razorpay Subscriptions/Recurring
 * Payments to be connected here; until then renewals fall back to a payment link.
 */
async function chargeMandate(sub: Subscription, orderId: string): Promise<{ ok: boolean; reason?: string; mandateBroken?: boolean }> {
  if (testPaymentsEnabled()) {
    await markPaid(orderId, `test_autopay_${Date.now()}`);
    return { ok: true };
  }
  // AutoPay not switched on for this Razorpay account: renewals go by pay link, the mandate isn't at fault.
  if (!autopayLive()) return { ok: false, reason: razorpayEnabled() ? "UPI AutoPay is not switched on (RAZORPAY_AUTOPAY)" : "No payment gateway configured" };
  if (!sub.mandateRef?.startsWith("token_") || !sub.rzpCustomerId) return { ok: false, reason: "No UPI AutoPay mandate on this subscription", mandateBroken: true };
  try {
    const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { user: { select: { email: true } } } });
    const rzpOrder = await createPlainOrder(order.totalPaise, order.number);
    await db.order.update({ where: { id: orderId }, data: { gatewayOrderId: rzpOrder.id } });
    // The bank debits after UPI's pre-debit notice; the webhook confirms the order (or sends a pay link if it fails).
    await createRecurringPayment(recurringPaymentBody({
      amountPaise: order.totalPaise, orderId: rzpOrder.id, customerId: sub.rzpCustomerId, token: sub.mandateRef,
      email: order.user.email, phone: sub.shipPhone, number: order.number,
    }));
    return { ok: true };
  } catch (e) {
    console.error("[autopay]", e instanceof Error ? e.message : e);
    return { ok: false, reason: "The AutoPay charge could not be started" };
  }
}

/** A renewal that couldn't be charged automatically: WhatsApp the customer a pay link (48 hours). */
export async function sendRenewalPayLink(order: { number: string; totalPaise: number }, phone: string) {
  await notify(
    "WHATSAPP", phone, "sub_pay_link",
    `Your Nutri Foodzee subscription box (order ${order.number}) is ready. Pay ₹${(order.totalPaise / 100).toFixed(0)} within 48 hours to ship it: ${site()}/pay/${order.number}`,
  );
}

async function renew(sub: Subscription & { items: SubscriptionItem[] }, now = new Date()) {
  const due = sub.nextRunAt;
  // After a missed run (server down for a while) send one box and count the next from now, not a catch-up burst.
  let next = addDays(due, sub.frequencyDays);
  if (next <= now) next = addDays(now, sub.frequencyDays);
  // Claim this delivery first: only the run that moves nextRunAt on renews it. Two runs at the same time
  // (cron + "Run renewals now") or a cancel/pause made since the list was read then do nothing.
  const claimed = await db.subscription.updateMany({ where: { id: sub.id, nextRunAt: due, status: { in: ["ACTIVE", "PAYMENT_ISSUE"] } }, data: { nextRunAt: next } });
  if (claimed.count !== 1) return "skipped-claimed";
  const pin = await checkPincode(sub.shipPincode);
  const quote = await quoteCart(sub.items.map((i) => ({ variantId: i.variantId, qty: i.qty })), {
    paymentMethod: "ONLINE",
    subscriptionDiscountPct: sub.discountPct,
    userId: sub.userId,
    codAllowedForPincode: pin.codAllowed,
    destination: { pincode: sub.shipPincode, state: sub.shipState },
  });

  if (!quote.lines.length) {
    await notify("WHATSAPP", sub.shipPhone, "sub_skipped_stock", `Your Nutri Foodzee subscription items are out of stock, so this delivery is skipped. Next delivery: ${next.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}.`);
    return "skipped-stock";
  }

  let order;
  try {
    order = await createOrder(sub.userId, quote, { name: sub.shipName, phone: sub.shipPhone, line1: sub.shipLine1, line2: sub.shipLine2, city: sub.shipCity, state: sub.shipState, pincode: sub.shipPincode, gstin: null }, "ONLINE", undefined, {
      subscriptionId: sub.id,
      actor: "subscription",
      note: `Subscription renewal${quote.problems.length ? ` · ${quote.problems.join("; ")}` : ""}`,
    });
  } catch (e) {
    // The order couldn't be made: give the delivery back so the next run tries again.
    await db.subscription.updateMany({ where: { id: sub.id, nextRunAt: next }, data: { nextRunAt: due } });
    throw e;
  }

  if (sub.payMode === "AUTOPAY" && sub.mandateStatus === "ACTIVE") {
    const charge = await chargeMandate(sub, order.id);
    if (charge.ok) return "charged";
    if (charge.mandateBroken || testPaymentsEnabled()) await db.subscription.update({ where: { id: sub.id }, data: { mandateStatus: "FAILED", status: "PAYMENT_ISSUE" } });
  }
  await sendRenewalPayLink(order, sub.shipPhone);
  return "pay-link";
}

/** Runs all due subscription work. Call from a scheduler (see /api/cron/subscriptions). */
export async function runSubscriptions(now = new Date()) {
  const result = { reminded: 0, resumed: 0, charged: 0, payLinks: 0, skipped: 0, errors: [] as string[] };

  // Resume paused subscriptions whose pause has ended.
  const resumable = await db.subscription.findMany({ where: { status: "PAUSED", pausedUntil: { lte: now } } });
  for (const s of resumable) {
    await db.subscription.update({ where: { id: s.id }, data: { status: "ACTIVE", pausedUntil: null, nextRunAt: s.nextRunAt < now ? now : s.nextRunAt } });
    result.resumed++;
  }

  // Reminder two days before each delivery, so customers can skip or change it.
  const soon = await db.subscription.findMany({ where: { status: "ACTIVE", nextRunAt: { gt: now, lte: addDays(now, 2) } } });
  for (const s of soon) {
    if (s.reminderSentFor && +s.reminderSentFor === +s.nextRunAt) continue;
    await notify("WHATSAPP", s.shipPhone, "sub_reminder", `Your next Nutri Foodzee box is scheduled for ${s.nextRunAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}. Skip or change it at ${site()}/account/subscriptions`);
    await db.subscription.update({ where: { id: s.id }, data: { reminderSentFor: s.nextRunAt } });
    result.reminded++;
  }

  const due = await db.subscription.findMany({ where: { status: { in: ["ACTIVE", "PAYMENT_ISSUE"] }, nextRunAt: { lte: now }, user: { blocked: false, deletedAt: null } }, include: { items: true }, take: 200 });
  for (const s of due) {
    try {
      const r = await renew(s, now);
      if (r === "skipped-claimed") continue;
      if (r === "charged") result.charged++;
      else if (r === "pay-link") result.payLinks++;
      else result.skipped++;
    } catch (e) {
      result.errors.push(`${s.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return result;
}
