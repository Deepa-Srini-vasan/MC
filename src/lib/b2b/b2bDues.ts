import { db } from "@/lib/core/db";
import { notify } from "@/lib/messaging/notify";
import { siteUrl } from "@/lib/core/site";
import { rupees } from "@/lib/core/money";
import { dueReminderNeeded } from "@/lib/b2b/b2bStatement";
import { TERMS_METHODS } from "@/lib/b2b/b2bAdvance";
import { escapeHtml } from "@/lib/messaging/emailTemplates";
import { orderBalance } from "@/lib/b2b/b2b";

/**
 * Overdue dues reminders (QA-194): for each business credit order past its due date with money still owed,
 * a WhatsApp to the account owner and an email to the business email, at most once every
 * Settings → b2bDueReminderDays days per order (0 = off). Run by the hourly follow-ups job.
 */
export async function runB2BDueReminders(now: Date, everyDays: number) {
  if (everyDays <= 0) return { sent: 0 };
  const open = await db.order.findMany({
    where: { paymentMethod: { in: [...TERMS_METHODS] }, businessId: { not: null }, status: { notIn: ["CANCELLED", "REFUNDED"] }, paymentStatus: { not: "PAID" }, dueDate: { lt: now } },
    select: { id: true, number: true, totalPaise: true, amountPaidPaise: true, dueDate: true, dueRemindedAt: true, creditNotes: { select: { totalPaise: true } }, business: { select: { businessName: true, email: true, user: { select: { phone: true } } } } },
    take: 500,
  });
  let sent = 0;
  for (const o of open) {
    const balancePaise = orderBalance(o);
    if (!o.business || !dueReminderNeeded({ dueDate: o.dueDate, balancePaise, dueRemindedAt: o.dueRemindedAt }, everyDays, now)) continue;
    // Claim it first so two overlapping runs can't both send.
    const claimed = await db.order.updateMany({ where: { id: o.id, dueRemindedAt: o.dueRemindedAt }, data: { dueRemindedAt: now } });
    if (!claimed.count) continue;
    const link = `${siteUrl()}/b2b/orders/${o.number}`;
    const due = o.dueDate!.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    const text = `Payment reminder from Nutri Foodzee: ${rupees(balancePaise, { decimals: true })} on order ${o.number} was due on ${due}. Pay or see bank details at ${link}. Already paid? Reply with the reference and we'll update it.`;
    await notify("WHATSAPP", o.business.user.phone, "b2b_dues_overdue", text, { orderNumber: o.number, link }).catch(() => {});
    if (o.business.email) {
      const html = `<p>Hello ${escapeHtml(o.business.businessName)},</p><p>${escapeHtml(text)}</p><p><a href="${link}">View order ${escapeHtml(o.number)}</a> · <a href="${siteUrl()}/b2b/statement">Download your statement (CSV)</a></p><p>Nutri Foodzee</p>`;
      await notify("EMAIL", o.business.email, "b2b_dues_overdue", text, undefined, { subject: `Payment reminder: order ${o.number}`, html, text }).catch(() => {});
    }
    sent++;
  }
  return { sent };
}
