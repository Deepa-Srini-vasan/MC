import { db } from "@/lib/core/db";
import { siteUrl } from "@/lib/core/site";
import { resolveParams } from "@/lib/messaging/messageTemplates";
import { anyTranslations, effectiveTemplate, whatsappFor } from "@/lib/messaging/messageOverrides";
import { fillWording } from "@/lib/messaging/messageTemplateRules";
import { slotLabel } from "@/lib/shipping/localSlots";

/**
 * Notification gateway. Every message is first stored in the Notification table (Admin →
 * Messages sent), then handed to a provider when its keys are set:
 *   WHATSAPP → Meta WhatsApp Cloud API (WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID), approved templates only
 *   SMS      → MSG91 Flow API (MSG91_AUTH_KEY, optional MSG91_SENDER_ID), DLT templates
 *   EMAIL    → Resend (RESEND_API_KEY + EMAIL_FROM, optional EMAIL_REPLY_TO). Customer emails are built from
 *              Admin → Email templates (src/lib/messaging/email.ts); staff alerts to "sales-team" go to SALES_TEAM_EMAIL.
 * Without keys (local development) nothing is sent: status stays LOGGED and the message is
 * printed to the server log, exactly as before. Template mapping: src/lib/messaging/messageTemplates.ts.
 * Status: LOGGED (no provider) → SENT / FAILED. The provider's message id or the failure reason
 * is added to the end of the stored body (the table has no separate column for it).
 */
type Channel = "WHATSAPP" | "SMS" | "EMAIL";
type SendResult = { ok: true; id: string } | { ok: false; error: string; retry: boolean };

const TIMEOUT_MS = 10_000;
const MAX_RETRIES = 2;
const BACKOFF_MS = [1_000, 3_000];
const isProd = () => process.env.NODE_ENV === "production";

export function messagingMode() {
  return {
    whatsapp: process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID ? "meta-cloud-api" : "log-only",
    sms: process.env.MSG91_AUTH_KEY ? "msg91" : "log-only",
    email: process.env.RESEND_API_KEY && process.env.EMAIL_FROM ? "resend" : "log-only",
  } as const;
}

/**
 * Stores the message and sends it through the channel's provider (if configured). Never throws
 * because of a provider problem; the outcome is recorded on the Notification row.
 * `vars` fills template variables directly (otherwise they're read from `body`).
 */
/** `attachments`: files sent with the email (base64 content), e.g. the invoice PDF. */
export type EmailParts = { subject: string; html: string; text: string; attachments?: { filename: string; content: string }[] };

export async function notify(channel: Channel, to: string, template: string, body: string, vars?: Record<string, string>, email?: EmailParts) {
  // Code defaults with Admin → Message templates overrides applied (template names, ids, wording, on/off).
  const eff = channel === "EMAIL" ? null : await effectiveTemplate(template);
  const spec = eff?.spec;
  // With approved wording set in the admin, the Messages log shows that wording filled in, i.e. what the
  // customer actually receives, instead of our own text (only when it doesn't carry our whole text as {{1}}).
  const params = spec?.whatsapp?.params ?? spec?.sms?.params ?? [];
  let text = body;
  // Never for messages carrying codes (login / delivery codes, gift cards): their stored text stays our own, masked below.
  if (spec?.secret) { /* keep body */ } else if (eff?.override?.wording && params.length && !params.includes("message")) {
    const p = resolveParams(params, body, vars);
    if ("values" in p) text = fillWording(eff.override.wording, p.values);
  } else if (eff?.override?.wording && !params.length) text = eff.override.wording;
  // OTP codes must never sit in logs or the database in production. Gift card codes are masked
  // everywhere (development too): only the provider receives the real code.
  const masked = spec?.secret ? maskGiftCardCodes(text) : text;
  const stored = spec?.secret && isProd() && masked === text ? masked.replace(/\b\d{4,8}\b/g, "••••••") : masked;
  if (eff?.off) {
    // Switched off by staff: kept in the log (so it's clear why nothing went out) but never sent.
    await db.notification.create({ data: { channel, to, template, body: `${stored}\n[Not sent: switched off in Admin → Message templates]`.slice(0, 5000), status: "OFF" } });
    return;
  }
  const row = await db.notification.create({ data: { channel, to, template, body: stored } });
  if (!isProd()) console.log(`[notify:${channel}] to=${to} ${template}: ${masked}`);

  const mode = messagingMode();
  const providerOn = channel === "WHATSAPP" ? mode.whatsapp !== "log-only" : channel === "SMS" ? mode.sms !== "log-only" : mode.email !== "log-only";
  if (!providerOn) {
    if (isProd()) warnOnce(`${channel} provider is not configured; messages are only logged`);
    return;
  }

  let result: SendResult;
  const phone = channel === "EMAIL" ? null : intlPhone(to);
  if (channel === "EMAIL") {
    const address = emailAddress(to);
    if (!address) result = { ok: false, error: to === "sales-team" ? "SALES_TEAM_EMAIL is not set" : "invalid email address", retry: false };
    else {
      const parts = email ?? { subject: `Nutri Foodzee: ${template.replace(/_/g, " ")}`, text: body, html: `<pre style="font-family:Arial,sans-serif;white-space:pre-wrap">${body.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre>` };
      result = await withRetry(() => sendResend(address, parts));
    }
  } else if (!phone) result = { ok: false, error: "invalid phone number", retry: false };
  else if (channel === "WHATSAPP") {
    // Customer's saved language (storefront switcher) when a translated template is approved.
    const language = (await anyTranslations()) ? await customerLanguage(to) : null;
    const t = eff ? whatsappFor(eff, language) : undefined;
    if (!t) result = { ok: false, error: `no WhatsApp template mapped for "${template}"`, retry: false };
    else {
      const p = resolveParams(t.params, body, vars);
      result = "missing" in p ? { ok: false, error: `template variable "${p.missing}" could not be filled`, retry: false } : await withRetry(() => sendWhatsApp(phone, t.name, t.language, p.values, !!t.otpButton));
    }
  } else {
    const t = spec?.sms;
    if (!t?.msg91TemplateId) result = { ok: false, error: `no MSG91/DLT template mapped for "${template}"`, retry: false };
    else {
      const p = resolveParams(t.params, body, vars);
      result = "missing" in p ? { ok: false, error: `template variable "${p.missing}" could not be filled`, retry: false } : await withRetry(() => sendMsg91(phone, t.msg91TemplateId, p.values));
    }
  }

  const label = channel === "WHATSAPP" ? "WhatsApp" : channel === "SMS" ? "MSG91" : "Resend";
  const suffix = result.ok ? `\n[${label} id: ${result.id}]` : `\n[Not sent: ${result.error}]`;
  await db.notification
    .update({ where: { id: row.id }, data: { status: result.ok ? "SENT" : "FAILED", body: (stored + suffix).slice(0, 5000) } })
    .catch(() => {});
  // No phone number or message text in the log, only what's needed to find the row.
  if (!result.ok) console.warn(`[notify] ${channel} ${template} FAILED (notification ${row.id}): ${result.error}`);
}

/** User.language (en | ta | hi …) of the customer with this phone number, if any. */
async function customerLanguage(to: string) {
  const d = to.replace(/\D/g, "").slice(-10);
  if (!/^[6-9]\d{9}$/.test(d)) return null;
  const u = await db.user.findFirst({ where: { phone: d }, select: { language: true } }).catch(() => null);
  return u?.language ?? null;
}

/** "ABCD-EFGH-JKLM-NPQR" → "XXXX-XXXX-XXXX-NPQR" (gift card codes; see src/lib/payments/giftCards.ts). */
export const maskGiftCardCodes = (s: string) => s.replace(/\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-([A-Z0-9]{4})\b/g, "XXXX-XXXX-XXXX-$1");

// ---------- Providers ----------

const EMAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[a-z]{2,}$/i;
/** "sales-team" → SALES_TEAM_EMAIL; otherwise the address itself if it looks valid. */
function emailAddress(to: string) {
  const a = (to === "sales-team" ? process.env.SALES_TEAM_EMAIL ?? "" : to).trim();
  return EMAIL_RE.test(a) ? a : null;
}

async function sendResend(to: string, e: EmailParts): Promise<SendResult> {
  const payload: Record<string, unknown> = { from: process.env.EMAIL_FROM, to: [to], subject: e.subject, html: e.html, text: e.text };
  if (process.env.EMAIL_REPLY_TO) payload.reply_to = process.env.EMAIL_REPLY_TO;
  if (e.attachments?.length) payload.attachments = e.attachments;
  return postJson("https://api.resend.com/emails", { Authorization: `Bearer ${process.env.RESEND_API_KEY}` }, payload, (j) => {
    const id = (j as { id?: string })?.id;
    return id ? { ok: true, id } : null;
  }, (j) => {
    const r = j as { message?: string; name?: string };
    return r?.message ? `Resend error: ${r.message}` : null;
  });
}

/** 10-digit Indian mobile → "91XXXXXXXXXX" (what both providers expect). */
function intlPhone(to: string) {
  const d = to.replace(/\D/g, "");
  if (/^[6-9]\d{9}$/.test(d)) return "91" + d;
  if (/^91[6-9]\d{9}$/.test(d)) return d;
  return null;
}

async function sendWhatsApp(to: string, name: string, language: string, params: string[], otpButton = false): Promise<SendResult> {
  const version = process.env.WHATSAPP_API_VERSION || "v21.0";
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(process.env.WHATSAPP_PHONE_NUMBER_ID!)}/messages`;
  const payload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "template",
    template: {
      name,
      language: { code: language },
      components: [
        ...(params.length ? [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }] : []),
        // Authentication templates: the "Copy code" button carries the code as well.
        ...(otpButton && params[0] ? [{ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: params[0] }] }] : []),
      ],
    },
  };
  return postJson(url, { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` }, payload, (j) => {
    const id = (j as { messages?: { id?: string }[] })?.messages?.[0]?.id;
    return id ? { ok: true, id } : null;
  }, (j) => {
    const e = (j as { error?: { message?: string; code?: number } })?.error;
    return e ? `Meta error ${e.code ?? ""} ${e.message ?? ""}`.trim() : null;
  });
}

/**
 * A free-text WhatsApp reply (the menu bot, staff chat replies). Meta allows these only within 24 hours of the
 * customer's last message, so use it only to answer a customer who just wrote. Logged like other messages.
 */
export async function sendWhatsAppText(to: string, template: string, body: string) {
  const row = await db.notification.create({ data: { channel: "WHATSAPP", to, template, body: body.slice(0, 5000) } });
  if (!isProd()) console.log(`[notify:WHATSAPP] to=${to} ${template}: ${body}`);
  if (messagingMode().whatsapp === "log-only") return;
  const phone = intlPhone(to);
  const version = process.env.WHATSAPP_API_VERSION || "v21.0";
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(process.env.WHATSAPP_PHONE_NUMBER_ID!)}/messages`;
  const payload = { messaging_product: "whatsapp", recipient_type: "individual", to: phone, type: "text", text: { preview_url: true, body: body.slice(0, 4096) } };
  const result: SendResult = !phone
    ? { ok: false, error: "invalid phone number", retry: false }
    : await withRetry(() => postJson(url, { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` }, payload, (j) => {
        const id = (j as { messages?: { id?: string }[] })?.messages?.[0]?.id;
        return id ? { ok: true, id } : null;
      }, (j) => {
        const e = (j as { error?: { message?: string; code?: number } })?.error;
        return e ? `Meta error ${e.code ?? ""} ${e.message ?? ""}`.trim() : null;
      }));
  const suffix = result.ok ? `\n[WhatsApp id: ${result.id}]` : `\n[Not sent: ${result.error}]`;
  await db.notification.update({ where: { id: row.id }, data: { status: result.ok ? "SENT" : "FAILED", body: (body + suffix).slice(0, 5000) } }).catch(() => {});
}

async function sendMsg91(to: string, templateId: string, params: string[]): Promise<SendResult> {
  // MSG91 Flow API. The MSG91 template's variables must be named ##var1##, ##var2##… in this order.
  const recipient: Record<string, string> = { mobiles: to };
  params.forEach((v, i) => (recipient[`var${i + 1}`] = v));
  const payload: Record<string, unknown> = { template_id: templateId, short_url: "0", recipients: [recipient] };
  if (process.env.MSG91_SENDER_ID) payload.sender = process.env.MSG91_SENDER_ID;
  return postJson("https://control.msg91.com/api/v5/flow", { authkey: process.env.MSG91_AUTH_KEY! }, payload, (j) => {
    const r = j as { type?: string; message?: string; request_id?: string };
    return r?.type === "success" ? { ok: true, id: String(r.request_id ?? r.message ?? "ok") } : null;
  }, (j) => {
    const r = j as { type?: string; message?: string };
    return r?.type === "error" ? `MSG91 error: ${r.message ?? "unknown"}` : null;
  });
}

async function postJson(
  url: string,
  auth: Record<string, string>,
  payload: unknown,
  success: (j: unknown) => { ok: true; id: string } | null,
  errorText: (j: unknown) => string | null,
): Promise<SendResult> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return { ok: false, error: timedOut ? "timed out after 10 s" : "network error", retry: true };
  }
  const json = await res.json().catch(() => null);
  if (res.ok) {
    const s = success(json);
    if (s) return s;
  }
  const msg = (errorText(json) ?? `HTTP ${res.status}`).replace(/\s+/g, " ").slice(0, 200);
  return { ok: false, error: msg, retry: res.status === 429 || res.status >= 500 };
}

async function withRetry(fn: () => Promise<SendResult>): Promise<SendResult> {
  let r = await fn();
  for (let i = 0; i < MAX_RETRIES && !r.ok && r.retry; i++) {
    await new Promise((ok) => setTimeout(ok, BACKOFF_MS[i]));
    r = await fn();
  }
  return r;
}

const warned = new Set<string>();
function warnOnce(msg: string) {
  if (warned.has(msg)) return;
  warned.add(msg);
  console.warn(`[notify] ${msg}`);
}

// ---------- Order status messages ----------

/** The track page with the order number filled in, so the customer only types their mobile number. */
const trackLink = (n: string) => `${siteUrl()}/track?number=${encodeURIComponent(n)}`;

const STATUS_MESSAGES: Record<string, (n: string) => string> = {
  CONFIRMED: (n) => `Your Nutri Foodzee order ${n} is confirmed. We'll let you know when it ships.`,
  COD_CONFIRM: (n) => `Please reply YES to confirm your cash-on-delivery order ${n}.`,
  PACKED: (n) => `Your order ${n} is packed and waiting for courier pickup.`,
  SHIPPED: (n) => `Your order ${n} has shipped. Track it at ${trackLink(n)}`,
  DELIVERED: (n) => `Your order ${n} was delivered. Enjoy! Tell us how you liked it.`,
  CANCELLED: (n) => `Your order ${n} has been cancelled. If you paid anything, it comes back to you: wallet refunds are instant, UPI/card/bank refunds take 5–7 working days.`,
  RTO: (n) => `We couldn't deliver order ${n}. Our team will contact you.`,
  REFUNDED: (n) => `Refund for order ${n} has been processed.`,
};

/** Order fields that make a status message mention the local delivery slot. */
type LocalSlotFields = { deliveryMode?: string | null; slotDate?: string | null; slotStartMin?: number | null; slotEndMin?: number | null };

export async function notifyOrderStatus(order: { number: string; shipPhone: string; userId?: string | null; customerDeletedAt?: Date | null } & LocalSlotFields, status: string) {
  // The customer deleted their account (privacy request): the order stays for the records, but no more messages.
  if (order.customerDeletedAt) return;
  // Browser push to the customer's own devices, if they allowed it (src/lib/messaging/webPush.ts). Loaded lazily.
  await import("@/lib/messaging/webPush").then((m) => m.pushOrderStatus(order, status)).catch(() => {});
  const msg = STATUS_MESSAGES[status];
  if (!msg) return;
  // The matching email (Admin → Email templates) for customers with an email address. Local deliveries have no
  // courier tracking, so no "shipped" email. Loaded lazily: src/lib/messaging/email.ts imports this file.
  if (!(order.deliveryMode === "LOCAL" && status === "SHIPPED")) {
    await import("@/lib/messaging/email").then((m) => m.sendOrderEmail(order.number, status)).catch((e) => console.warn(`[notify] order email for ${order.number} failed: ${e instanceof Error ? e.message : e}`));
  }
  // Local delivery by our own riders: the confirmation names the slot; "out for delivery" is sent with
  // the delivery code by src/lib/shipping/localDelivery.ts instead of the courier "has shipped" message.
  if (order.deliveryMode === "LOCAL") {
    if (status === "SHIPPED") return;
    if (order.slotDate && order.slotStartMin != null && order.slotEndMin != null && (status === "CONFIRMED" || status === "COD_CONFIRM")) {
      const slot = slotLabel(order.slotDate, order.slotStartMin, order.slotEndMin);
      const text = status === "CONFIRMED"
        ? `Your Nutri Foodzee order ${order.number} is confirmed. Our own delivery team will bring it on ${slot}.`
        : `Please reply YES to confirm your cash-on-delivery order ${order.number}. Our own delivery team will bring it on ${slot}.`;
      await notify("WHATSAPP", order.shipPhone, status === "CONFIRMED" ? "order_confirmed_local" : "order_cod_confirm_local", text, { orderNumber: order.number, slot });
      return;
    }
  }
  await notify("WHATSAPP", order.shipPhone, `order_${status.toLowerCase()}`, msg(order.number), { orderNumber: order.number, link: trackLink(order.number) });
  await orderSms(order.number, order.shipPhone, status);
}

/** Order milestones that also go by SMS (questionnaire / QA-123), when Settings → Order SMS is on. */
export const ORDER_SMS_STATUSES = ["CONFIRMED", "SHIPPED", "DELIVERED", "CANCELLED"];

/** SMS for an order milestone, only when its MSG91 template is set up (Admin → Message templates), so nothing fails noisily. */
async function orderSms(number: string, phone: string, status: string) {
  if (!ORDER_SMS_STATUSES.includes(status)) return;
  const { getSettings } = await import("@/lib/core/settings");
  if (!(await getSettings()).orderSms) return;
  const template = `order_${status.toLowerCase()}`;
  const eff = await effectiveTemplate(template);
  if (!eff?.spec?.sms?.msg91TemplateId || eff.off) return;
  await notify("SMS", phone, template, STATUS_MESSAGES[status](number), { orderNumber: number, link: trackLink(number) });
}
