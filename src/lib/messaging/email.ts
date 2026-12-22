import { db } from "@/lib/core/db";
import { notify, type EmailParts } from "@/lib/messaging/notify";
import { siteUrl } from "@/lib/core/site";
import { rupees } from "@/lib/core/money";
import { optOutUrl } from "@/lib/marketing/campaigns";
import { invoiceOrderFor } from "@/lib/orders/invoiceOrder";
import { invoicePdf } from "@/lib/finance/invoicePdf";
import { EMAIL_DEFS, defaultContent, isDefaultContent, renderEmail, type EmailContent, type EmailKey, type EmailVar } from "@/lib/messaging/emailTemplates";

/**
 * Sends store emails from the templates in Admin → Email templates (built-in wording until staff edit
 * one). Goes through notify(), so every email is in Messages sent and is only logged until an email
 * provider is set up (see src/lib/messaging/notify.ts).
 */

/** The wording in use for an email: the store's edited version, or the built-in default. */
export async function emailContent(key: EmailKey): Promise<{ content: EmailContent; enabled: boolean; edited: boolean; updatedAt: Date | null; updatedBy: string | null }> {
  const row = await db.emailTemplate.findUnique({ where: { key } });
  if (!row) return { content: defaultContent(key), enabled: true, edited: false, updatedAt: null, updatedBy: null };
  const { subject, preheader, body, buttonText, buttonLink } = row;
  return { content: { subject, preheader, body, buttonText, buttonLink }, enabled: row.enabled, edited: !isDefaultContent(key, { subject, preheader, body, buttonText, buttonLink }), updatedAt: row.updatedAt, updatedBy: row.updatedBy };
}

export const firstName = (n: string | null | undefined) => (n ?? "").trim().split(/\s+/)[0] ?? "";

/**
 * Sends one email to a customer. Skipped (returns false) when the template is turned off, the customer
 * has no email or deleted their account, or, for offers and reminders, opted out of them.
 */
export async function sendCustomerEmail(key: EmailKey, userId: string, vars: Partial<Record<EmailVar, string>> = {}, attachments?: EmailParts["attachments"]) {
  const def = EMAIL_DEFS[key];
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true, name: true, marketingOptOut: true, deletedAt: true, blocked: true, role: true } });
  if (!user?.email || user.deletedAt || user.role !== "CUSTOMER") return false;
  if (def.marketing && (user.marketingOptOut || user.blocked)) return false;
  const t = await emailContent(key);
  if (!t.enabled) return false;
  const site = siteUrl();
  const e = renderEmail(t.content, { siteUrl: site, vars: { name: firstName(user.name), ...vars }, unsubscribeUrl: def.marketing ? await optOutUrl(userId) : undefined });
  const files = attachments?.length ? `\n[Attached: ${attachments.map((a) => a.filename).join(", ")}]` : "";
  await notify("EMAIL", user.email, `email_${key}`, `Subject: ${e.subject}\n\n${e.text}${files}`, undefined, { ...e, attachments });
  return true;
}

const ORDER_EMAIL: Record<string, EmailKey> = {
  CONFIRMED: "order_confirmed",
  SHIPPED: "order_shipped",
  DELIVERED: "order_delivered",
  CANCELLED: "order_cancelled",
  REFUNDED: "order_refunded",
};

/** The order email for a status change, if there is one and the customer has an email address. */
export async function sendOrderEmail(orderNumber: string, status: string) {
  const key = ORDER_EMAIL[status];
  if (!key) return false;
  const o = await db.order.findUnique({ where: { number: orderNumber }, select: { userId: true, number: true, totalPaise: true, customerDeletedAt: true } });
  if (!o || o.customerDeletedAt) return false;
  const link = status === "SHIPPED" ? `/track?number=${encodeURIComponent(o.number)}` : `/order/${o.number}`;
  // The confirmed email carries the tax invoice as a PDF.
  let attachments: EmailParts["attachments"];
  if (status === "CONFIRMED") {
    const inv = await invoiceOrderFor(o.number, null).catch(() => null);
    const pdf = inv ? await invoicePdf(inv).catch((err) => (console.error("invoice pdf failed", err), null)) : null;
    if (pdf) attachments = [{ filename: `Invoice-${o.number}.pdf`, content: pdf.toString("base64") }];
  }
  return sendCustomerEmail(key, o.userId, { orderNumber: o.number, total: rupees(o.totalPaise, { decimals: true }), link }, attachments);
}
