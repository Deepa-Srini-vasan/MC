import { randomBytes } from "node:crypto";
import { db } from "@/lib/core/db";
import { notify } from "@/lib/messaging/notify";
import { siteUrl } from "@/lib/core/site";

/** Email newsletter (QA-093): double opt-in sign-up from the store footer. */
export const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * Adds (or re-adds) an address and emails the confirm link. Already confirmed and subscribed: nothing is sent,
 * and the reply is the same either way, so the form can't be used to find out who is on the list.
 */
export async function signUp(emailRaw: string, language: string, source = "FOOTER") {
  const email = emailRaw.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return false;
  const existing = await db.newsletterSubscriber.findUnique({ where: { email } });
  if (existing?.confirmedAt && !existing.unsubscribedAt) return true;
  const sub = existing
    ? await db.newsletterSubscriber.update({ where: { id: existing.id }, data: { unsubscribedAt: null, confirmedAt: null, language, source } })
    : await db.newsletterSubscriber.create({ data: { email, token: randomBytes(18).toString("base64url"), language, source } });
  const link = `${siteUrl()}/newsletter/${sub.token}`;
  const text = `Please confirm you'd like Nutri Foodzee emails (new products, recipes and offers):\n${link}\n\nIf you didn't sign up, ignore this email and nothing more will be sent.`;
  const html = `<p>Please confirm you'd like Nutri Foodzee emails (new products, recipes and offers).</p><p><a href="${esc(link)}">Confirm my sign-up</a></p><p style="color:#666;font-size:13px">If you didn't sign up, ignore this email and nothing more will be sent.</p>`;
  await notify("EMAIL", email, "newsletter_confirm", `Subject: Confirm your Nutri Foodzee sign-up\n\n${text}`, undefined, { subject: "Confirm your Nutri Foodzee sign-up", html, text });
  return true;
}

export const subscriberByToken = (token: string) =>
  /^[A-Za-z0-9_-]{10,60}$/.test(token) ? db.newsletterSubscriber.findUnique({ where: { token } }) : Promise.resolve(null);

/** The unsubscribe link to put in every newsletter email sent to this address. */
export const newsletterUnsubscribeUrl = (token: string) => `${siteUrl()}/newsletter/${token}?stop=1`;
