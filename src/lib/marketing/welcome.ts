import { db } from "@/lib/core/db";
import { notify } from "@/lib/messaging/notify";
import { getSettings } from "@/lib/core/settings";
import { siteUrl } from "@/lib/core/site";
import { tagLink } from "@/lib/marketing/utm";
import { COUNTED, VALID_PHONE } from "@/lib/marketing/segments";
import { optOutUrl } from "@/lib/marketing/campaigns";
import { firstName, sendCustomerEmail } from "@/lib/messaging/email";

/**
 * Welcome series for new customer accounts (run with the follow-ups job, /api/cron/followups):
 *  1. Welcome: `welcomeDelayMinutes` after sign-up (so they've had time to add their name and email), a
 *     WhatsApp welcome plus the "Welcome" email if they gave an email address.
 *  2. Follow-up: `welcomeFollowupDays` after sign-up, the "Welcome follow-up" email, only if they still
 *     haven't ordered.
 * Both count as marketing: customers who opted out, blocked or deleted accounts and business buyers are
 * never messaged, and every message has the opt-out link. Accounts older than the step's time plus
 * CATCH_UP_DAYS are skipped, so turning this on never messages the existing customer list.
 * Each person is claimed (welcomeSentAt / welcomeFollowupSentAt) before sending, so it happens once.
 */
export const WELCOME_CATCH_UP_DAYS = 7;
export const WELCOME_WHATSAPP = "welcome";

const MIN = 60_000;
const DAY = 86_400_000;

const baseWhere = { role: "CUSTOMER", blocked: false, deletedAt: null, business: { is: null }, membership: { is: null } } as const;

export async function runWelcome(now = new Date()) {
  const s = await getSettings();
  if (!s.welcomeMessagesOn) return { welcomed: 0, followups: 0, skipped: 0, off: true };
  let welcomed = 0, followups = 0, skipped = 0;

  // 1. Welcome
  const delay = Math.max(0, s.welcomeDelayMinutes) * MIN;
  const fresh = await db.user.findMany({
    where: { ...baseWhere, welcomeSentAt: null, createdAt: { lte: new Date(+now - delay), gte: new Date(+now - delay - WELCOME_CATCH_UP_DAYS * DAY) } },
    select: { id: true, phone: true, name: true, email: true, marketingOptOut: true },
    orderBy: { createdAt: "asc" },
    take: 300,
  });
  for (const u of fresh) {
    const claim = await db.user.updateMany({ where: { id: u.id, welcomeSentAt: null }, data: { welcomeSentAt: now } });
    if (!claim.count) continue;
    if (u.marketingOptOut) { skipped++; continue; }
    let sent = false;
    if (VALID_PHONE.test(u.phone)) {
      const link = tagLink(`${siteUrl()}/`, { source: "whatsapp", medium: "welcome", campaign: "welcome" }, siteUrl());
      const name = firstName(u.name) || "there";
      const body = `Hi ${name}, welcome to Nutri Foodzee! 🌾 Tasty millet food for the whole family, made in Tiruchengode. Start here: ${link}\n\nReply STOP or tap ${await optOutUrl(u.id)} to stop offers`;
      await notify("WHATSAPP", u.phone, WELCOME_WHATSAPP, body, { name, link });
      sent = true;
    }
    if (await sendCustomerEmail("welcome", u.id)) sent = true;
    if (sent) welcomed++;
    else skipped++;
  }

  // 2. Follow-up email for people who haven't ordered yet
  const days = s.welcomeFollowupDays;
  if (days > 0) {
    const due = await db.user.findMany({
      where: {
        ...baseWhere,
        welcomeSentAt: { not: null },
        welcomeFollowupSentAt: null,
        createdAt: { lte: new Date(+now - days * DAY), gte: new Date(+now - (days + WELCOME_CATCH_UP_DAYS) * DAY) },
      },
      select: { id: true, email: true, marketingOptOut: true },
      take: 300,
    });
    for (const u of due) {
      const claim = await db.user.updateMany({ where: { id: u.id, welcomeFollowupSentAt: null }, data: { welcomeFollowupSentAt: now } });
      if (!claim.count) continue;
      const ordered = await db.order.count({ where: { ...COUNTED, userId: u.id } });
      if (ordered || !u.email || u.marketingOptOut) { skipped++; continue; }
      if (await sendCustomerEmail("welcome_followup", u.id)) followups++;
      else skipped++;
    }
  }
  return { welcomed, followups, skipped, off: false };
}

/** For Admin → Email templates: what the series did in the last 30 days. */
export async function welcomeSummary(now = new Date()) {
  const since = new Date(+now - 30 * DAY);
  const [welcomed, followups, signups] = await Promise.all([
    db.user.count({ where: { welcomeSentAt: { gte: since } } }),
    db.notification.count({ where: { template: "email_welcome_followup", createdAt: { gte: since } } }),
    db.user.count({ where: { role: "CUSTOMER", createdAt: { gte: since } } }),
  ]);
  return { welcomed, followups, signups };
}
