import { db } from "@/lib/core/db";
import { runB2BDueReminders } from "@/lib/b2b/b2bDues";
import { notify } from "@/lib/messaging/notify";
import { getSettings } from "@/lib/core/settings";
import { siteUrl } from "@/lib/core/site";
import { tagLink } from "@/lib/marketing/utm";
import { COUNTED, VALID_PHONE } from "@/lib/marketing/segments";
import { optOutUrl } from "@/lib/marketing/campaigns";
import { runChatHousekeeping } from "@/lib/messaging/chat";
import { runWelcome } from "@/lib/marketing/welcome";
import { syncAffiliateCommissions } from "@/lib/marketing/affiliates";

/**
 * Automatic messages after delivery (run from /api/cron/followups, which also runs the welcome series in ./welcome.ts):
 *  - Review request: `reviewRequestDays` after delivery, for products in the order the customer
 *    hasn't reviewed yet. One message per order.
 *  - Reorder reminder: `reorderReminderDays` after delivery ("you may be running low"), unless the
 *    customer has ordered again since or has an active subscription. One message per order.
 *
 * Both are treated as marketing: customers who opted out of offers, blocked customers and B2B
 * orders are never messaged, and every message carries the opt-out link.
 * Orders delivered more than CATCH_UP_DAYS past the due day are ignored, so turning a follow-up
 * on (or the job being down for a while) never messages people about old orders.
 */
export const CATCH_UP_DAYS = 7;
export const FOLLOWUP_TEMPLATES = { review: "review_followup", reorder: "reorder_reminder" } as const;

const DAY = 86_400_000;
const firstName = (n: string | null) => (n ?? "").trim().split(/\s+/)[0] || "there";
const stopLine = (url: string) => `Reply STOP or tap ${url} to stop offers`;

const eligibleOrder = (days: number, now: Date) => ({
  status: "DELIVERED",
  channel: "RETAIL",
  deliveredAt: { lte: new Date(+now - days * DAY), gte: new Date(+now - (days + CATCH_UP_DAYS) * DAY) },
  customerDeletedAt: null,
  user: { role: "CUSTOMER", blocked: false, marketingOptOut: false, deletedAt: null },
});

export async function runReviewRequests(now = new Date(), days?: number) {
  const s = await getSettings();
  const d = days ?? s.reviewRequestDays;
  if (!d || d <= 0) return { sent: 0, skipped: 0, off: true };
  const orders = await db.order.findMany({
    where: { ...eligibleOrder(d, now), reviewRequestedAt: null },
    select: {
      id: true, number: true, userId: true,
      user: { select: { name: true, phone: true } },
      items: { where: { isFreeGift: false }, select: { productName: true, variant: { select: { product: { select: { id: true, slug: true, name: true } } } } } },
    },
    take: 300,
  });
  let sent = 0, skipped = 0;
  for (const o of orders) {
    const products = [...new Map(o.items.map((i) => [i.variant.product.id, i.variant.product])).values()];
    const reviewed = await db.review.findMany({ where: { userId: o.userId, productId: { in: products.map((p) => p.id) } }, select: { productId: true } });
    const todo = products.filter((p) => !reviewed.some((r) => r.productId === p.id));
    if (!todo.length || !VALID_PHONE.test(o.user.phone)) {
      // Nothing to ask about (already reviewed everything) or no mobile: settle the order so it isn't checked again.
      await db.order.updateMany({ where: { id: o.id, reviewRequestedAt: null }, data: { reviewRequestedAt: now } });
      skipped++;
      continue;
    }
    // Claim the order first so overlapping runs can't both message
    const claim = await db.order.updateMany({ where: { id: o.id, reviewRequestedAt: null }, data: { reviewRequestedAt: now } });
    if (!claim.count) continue;
    const names = todo.length === 1 ? todo[0]!.name : `${todo[0]!.name} and ${todo.length - 1} more`;
    const body = `Hi ${firstName(o.user.name)}, how are you finding ${names} from order ${o.number}? A quick review helps other families choose millets${s.reviewPhotoPoints ? ` (add a photo and get ${s.reviewPhotoPoints} Club points)` : ""}: ${tagLink(`${siteUrl()}/p/${todo[0]!.slug}#reviews`, { source: "whatsapp", medium: "followup", campaign: "review" }, siteUrl())}\n\n${stopLine(await optOutUrl(o.userId))}`;
    await notify("WHATSAPP", o.user.phone, FOLLOWUP_TEMPLATES.review, body);
    sent++;
  }
  return { sent, skipped, off: false };
}

export async function runReorderReminders(now = new Date(), days?: number) {
  const d = days ?? (await getSettings()).reorderReminderDays;
  if (!d || d <= 0) return { sent: 0, skipped: 0, off: true };
  const orders = await db.order.findMany({
    where: { ...eligibleOrder(d, now), reorderRemindedAt: null, subscriptionId: null },
    select: {
      id: true, number: true, userId: true, createdAt: true,
      user: { select: { name: true, phone: true } },
      items: { where: { isFreeGift: false }, select: { productName: true } },
    },
    take: 300,
  });
  let sent = 0, skipped = 0;
  for (const o of orders) {
    const [orderedSince, activeSub] = await Promise.all([
      db.order.count({ where: { ...COUNTED, userId: o.userId, createdAt: { gt: o.createdAt }, id: { not: o.id } } }),
      db.subscription.count({ where: { userId: o.userId, status: { in: ["ACTIVE", "PAYMENT_ISSUE"] } } }),
    ]);
    // Not marked: the field means "a reminder was sent"; these drop out of the window on their own.
    if (orderedSince || activeSub || !VALID_PHONE.test(o.user.phone) || !o.items.length) { skipped++; continue; }
    const claim = await db.order.updateMany({ where: { id: o.id, reorderRemindedAt: null }, data: { reorderRemindedAt: now } });
    if (!claim.count) continue;
    const names = [...new Set(o.items.map((i) => i.productName))];
    const what = names.length === 1 ? names[0] : `${names[0]} and ${names.length - 1} more`;
    const body = `Hi ${firstName(o.user.name)}, running low on ${what}? Buy again in one tap: ${tagLink(`${siteUrl()}/order/${o.number}`, { source: "whatsapp", medium: "followup", campaign: "reorder" }, siteUrl())}\n\n${stopLine(await optOutUrl(o.userId))}`;
    await notify("WHATSAPP", o.user.phone, FOLLOWUP_TEMPLATES.reorder, body);
    sent++;
  }
  return { sent, skipped, off: false };
}

export async function runFollowups(now = new Date()) {
  const s = await getSettings();
  const [review, reorder, welcome, affiliates, chats, b2bDues] = await Promise.all([runReviewRequests(now, s.reviewRequestDays), runReorderReminders(now, s.reorderReminderDays), runWelcome(now), syncAffiliateCommissions(now), runChatHousekeeping(now, s), runB2BDueReminders(now, s.b2bDueReminderDays)]);
  return { review, reorder, welcome, affiliates, chats, b2bDues };
}

/** For the admin: on/off and how many were sent in the last 30 days. */
export async function followupSummary(now = new Date()) {
  const s = await getSettings();
  const since = new Date(+now - 30 * DAY);
  const [review, reorder] = await Promise.all([
    db.order.count({ where: { reviewRequestedAt: { gte: since } } }),
    db.order.count({ where: { reorderRemindedAt: { gte: since } } }),
  ]);
  const [reviewMsgs, reorderMsgs] = await Promise.all([
    db.notification.count({ where: { template: FOLLOWUP_TEMPLATES.review, createdAt: { gte: since } } }),
    db.notification.count({ where: { template: FOLLOWUP_TEMPLATES.reorder, createdAt: { gte: since } } }),
  ]);
  return {
    review: { days: s.reviewRequestDays, on: s.reviewRequestDays > 0, sent30: reviewMsgs, handled30: review },
    reorder: { days: s.reorderReminderDays, on: s.reorderReminderDays > 0, sent30: reorderMsgs, handled30: reorder },
  };
}
