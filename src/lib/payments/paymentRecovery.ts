import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { notify } from "@/lib/messaging/notify";
import { getSettings } from "@/lib/core/settings";
import { siteUrl } from "@/lib/core/site";

/**
 * Failed-payment recovery for website orders paid online (and partial-COD advances):
 *  1. Reminder: `payReminderMinutes` after the order was placed, if it still isn't paid, a WhatsApp with the
 *     pay link, while the items are still held (unpaid orders expire after UNPAID_HOLD_MINUTES, see
 *     expireStaleOrders in ./orders.ts). Sent only if at least MIN_LEFT_MINUTES of the hold are left.
 *  2. Lapsed: when an unpaid order expires, a WhatsApp saying the order wasn't placed, with a link to the
 *     order page (it has Buy again). Setting `payLapsedMessageOn`.
 * Both are service messages about the customer's own order (sent to the account's number, not the delivery
 * number, which may be a gift recipient). Neither is sent when the customer has since placed another order
 * (they usually retry, often with COD), for subscription renewals (they have their own pay-link messages),
 * B2B orders or deleted accounts. Each order is claimed (payReminderAt / payLapsedAt) before sending.
 * Run often: POST /api/cron/payments every 5 minutes.
 */
export const UNPAID_HOLD_MINUTES = 30;
export const MIN_LEFT_MINUTES = 5;
export const PAY_TEMPLATES = { reminder: "pay_reminder", lapsed: "pay_lapsed" } as const;

const MIN = 60_000;

/** Unpaid website orders this applies to. */
export const RECOVERABLE: Prisma.OrderWhereInput = {
  status: "PENDING_PAYMENT",
  channel: "RETAIL",
  subscriptionId: null,
  customerDeletedAt: null,
  OR: [{ paymentMethod: "ONLINE" }, { paymentMethod: "COD", paymentStatus: "ADVANCE_DUE" }],
};

/** Did the customer place another (not cancelled) order after this one? Then they've moved on. */
async function orderedAgain(userId: string, after: Date, orderId: string) {
  return (await db.order.count({ where: { userId, id: { not: orderId }, createdAt: { gt: after }, status: { not: "CANCELLED" } } })) > 0;
}

/** Minutes left of the hold, rounded down (for the message). */
export const minutesLeft = (createdAt: Date, now: Date) => Math.floor((+createdAt + UNPAID_HOLD_MINUTES * MIN - +now) / MIN);

export async function runPaymentReminders(now = new Date()) {
  const s = await getSettings();
  const after = s.payReminderMinutes;
  if (!after || after <= 0 || after > UNPAID_HOLD_MINUTES - MIN_LEFT_MINUTES) return { sent: 0, skipped: 0, off: true };
  const due = await db.order.findMany({
    where: {
      ...RECOVERABLE,
      payReminderAt: null,
      createdAt: { lte: new Date(+now - after * MIN), gt: new Date(+now - (UNPAID_HOLD_MINUTES - MIN_LEFT_MINUTES) * MIN) },
      user: { deletedAt: null, blocked: false, role: "CUSTOMER" },
    },
    select: { id: true, number: true, userId: true, createdAt: true, paymentStatus: true, user: { select: { phone: true } } },
    take: 200,
  });
  let sent = 0, skipped = 0;
  for (const o of due) {
    const claim = await db.order.updateMany({ where: { id: o.id, payReminderAt: null, status: "PENDING_PAYMENT" }, data: { payReminderAt: now } });
    if (!claim.count) continue;
    if (await orderedAgain(o.userId, o.createdAt, o.id)) { skipped++; continue; }
    const link = `${siteUrl()}/pay/${o.number}`;
    const left = Math.max(MIN_LEFT_MINUTES, minutesLeft(o.createdAt, now));
    const what = o.paymentStatus === "ADVANCE_DUE" ? "the advance for your cash-on-delivery order" : "your order";
    const body = `Your Nutri Foodzee order ${o.number} isn't paid yet. Complete the payment for ${what} here: ${link} We're holding your items for about ${left} more minutes.`;
    await notify("WHATSAPP", o.user.phone, PAY_TEMPLATES.reminder, body, { orderNumber: o.number, link });
    sent++;
  }
  return { sent, skipped, off: false };
}

/**
 * Called by expireStaleOrders right after it cancels an unpaid order (silently). Never throws.
 * "sent" / "moved-on" (they've ordered again: no message needed) / "not-applicable" (caller sends the usual one).
 */
export async function notifyPaymentLapsed(orderId: string, now = new Date()): Promise<"sent" | "moved-on" | "not-applicable"> {
  try {
    const s = await getSettings();
    if (!s.payLapsedMessageOn) return "not-applicable";
    const o = await db.order.findUnique({
      where: { id: orderId },
      select: {
        id: true, number: true, userId: true, createdAt: true, status: true, channel: true, subscriptionId: true, customerDeletedAt: true, payLapsedAt: true,
        user: { select: { phone: true, deletedAt: true, blocked: true, role: true } },
      },
    });
    if (!o || o.status !== "CANCELLED" || o.channel !== "RETAIL" || o.subscriptionId || o.customerDeletedAt) return "not-applicable";
    if (o.user.deletedAt || o.user.blocked || o.user.role !== "CUSTOMER") return "not-applicable";
    if (o.payLapsedAt) return "sent";
    const claim = await db.order.updateMany({ where: { id: o.id, payLapsedAt: null }, data: { payLapsedAt: now } });
    if (!claim.count) return "sent";
    if (await orderedAgain(o.userId, o.createdAt, o.id)) return "moved-on";
    const link = `${siteUrl()}/order/${o.number}`;
    const body = `Your Nutri Foodzee order ${o.number} wasn't placed because the payment didn't go through, so nothing was charged. If money was deducted, reply here and we'll sort it out. Your items are one tap away (Buy again): ${link}`;
    await notify("WHATSAPP", o.user.phone, PAY_TEMPLATES.lapsed, body, { orderNumber: o.number, link });
    return "sent";
  } catch (e) {
    console.warn(`[paymentRecovery] lapsed message for ${orderId} failed: ${e instanceof Error ? e.message : e}`);
    return "not-applicable";
  }
}

/** For Admin → Payments: what recovery did for orders placed in the period. */
export async function paymentRecoverySummary(range: { start: Date; end: Date }) {
  const placed = { createdAt: { gte: range.start, lt: range.end } };
  const [reminded, paidAfter, lapsed] = await Promise.all([
    db.order.count({ where: { ...placed, payReminderAt: { not: null } } }),
    db.order.aggregate({ where: { ...placed, payReminderAt: { not: null }, status: { notIn: ["PENDING_PAYMENT", "CANCELLED"] } }, _count: true, _sum: { totalPaise: true } }),
    db.order.findMany({ where: { ...placed, payLapsedAt: { not: null } }, select: { userId: true, payLapsedAt: true }, take: 2000 }),
  ]);
  // Came back within 48 hours of the "not placed" message and ordered.
  let reordered = 0;
  for (const l of lapsed) {
    const n = await db.order.count({ where: { userId: l.userId, createdAt: { gt: l.payLapsedAt!, lt: new Date(+l.payLapsedAt! + 48 * 3600_000) }, status: { notIn: ["PENDING_PAYMENT", "CANCELLED"] } } });
    if (n) reordered++;
  }
  return { reminded, paidAfter: paidAfter._count, paidAfterPaise: paidAfter._sum.totalPaise ?? 0, lapsed: lapsed.length, reordered };
}
