/**
 * Maps our internal message keys (the `template` argument of notify()) to the provider
 * templates used in production.
 *
 * TODO(owner): every `whatsapp.name` below must exactly match a template APPROVED in Meta
 * Business Manager → WhatsApp Manager → Message templates (same name, language "en", and the
 * body variables {{1}}, {{2}}… in the order given in `params`). The suggested wording for each
 * template is in `sample`. Every `sms.msg91TemplateId` must be the MSG91 template id linked to a
 * DLT-approved template (Jio/Vi/Airtel DLT portal) whose variables match `params`.
 * Until a key has an approved template, messages for it are marked FAILED with the reason
 * (nothing is sent) — see the Messages log in the admin panel.
 *
 * Parameters are filled from the `vars` passed to notify() or, if not passed, read from the
 * message text we already build (order number, OTP code, link, or the whole message).
 */

export type ParamName = "message" | "code" | "orderNumber" | "returnNumber" | "link" | "name" | "points" | "slot";

export type TemplateSpec = {
  /** Meta category to choose when creating the template. */
  category: "UTILITY" | "MARKETING" | "AUTHENTICATION";
  /** otpButton: an AUTHENTICATION template with a "Copy code" button (Meta needs the code on the button too). */
  whatsapp?: { name: string; language: string; params: ParamName[]; otpButton?: boolean };
  sms?: { msg91TemplateId: string; dltTemplateId: string; params: ParamName[] };
  /** Body text to submit for approval (variables as {{1}}, {{2}}…). */
  sample: string;
  /** Message contains a secret (OTP): never logged in production, body masked in the database. */
  secret?: boolean;
};

const wa = (name: string, params: ParamName[] = ["message"]) => ({ name, language: "en", params });
const util = (name: string, sample: string, params?: ParamName[]): TemplateSpec => ({ category: "UTILITY", whatsapp: wa(name, params), sample });
const mkt = (name: string, sample: string, params?: ParamName[]): TemplateSpec => ({ category: "MARKETING", whatsapp: wa(name, params), sample });

const ORDER = ["orderNumber"] as ParamName[];
/** MSG91 ids for an order-status SMS from env (MSG91_ORDER_SHIPPED_TEMPLATE_ID / _DLT_TEMPLATE_ID); empty = not set up. */
const smsSpec = (status: string, params: ParamName[]) => ({
  msg91TemplateId: process.env[`MSG91_ORDER_${status}_TEMPLATE_ID`] ?? "",
  dltTemplateId: process.env[`MSG91_ORDER_${status}_DLT_TEMPLATE_ID`] ?? "",
  params,
});
const RETURN = ["returnNumber", "message"] as ParamName[];

export const MESSAGE_TEMPLATES: Record<string, TemplateSpec> = {
  // ---- Login ----
  login_otp: {
    category: "AUTHENTICATION",
    secret: true,
    // SMS by default (set MSG91_OTP_TEMPLATE_ID and the DLT id). Customers can also ask for the code on WhatsApp:
    // create an AUTHENTICATION template named mc_login_otp with a "Copy code" button in Meta.
    whatsapp: { name: "mc_login_otp", language: "en", params: ["code"], otpButton: true },
    sms: { msg91TemplateId: process.env.MSG91_OTP_TEMPLATE_ID ?? "", dltTemplateId: process.env.MSG91_OTP_DLT_TEMPLATE_ID ?? "", params: ["code"] },
    sample: "{{1}} is your Nutri Foodzee login code. It expires in 5 minutes. - Nutri Foodzee",
  },
  // High-value COD: confirms the delivery number (src/lib/orders/codOtp.ts). Its own DLT template if set, else the login one.
  cod_otp: {
    category: "AUTHENTICATION",
    secret: true,
    sms: {
      msg91TemplateId: process.env.MSG91_COD_OTP_TEMPLATE_ID || process.env.MSG91_OTP_TEMPLATE_ID || "",
      dltTemplateId: process.env.MSG91_COD_OTP_DLT_TEMPLATE_ID || process.env.MSG91_OTP_DLT_TEMPLATE_ID || "",
      params: ["code"],
    },
    sample: "{{1}} is your Nutri Foodzee code to confirm your cash on delivery order. It expires in 5 minutes. - Nutri Foodzee",
  },

  // ---- Order status (notifyOrderStatus) ----
  // Order SMS (MSG91, DLT-registered): set each template's MSG91 + DLT ids in Admin → Message templates
  // (or the MSG91_ORDER_* env vars). Sent alongside WhatsApp when Settings → "Order SMS" is on.
  order_confirmed: { ...util("mc_order_confirmed", "Your Nutri Foodzee order {{1}} is confirmed. We'll let you know when it ships.", ORDER), sms: smsSpec("CONFIRMED", ORDER) },
  order_cod_confirm: util("mc_order_cod_confirm", "Please reply YES to confirm your cash-on-delivery order {{1}}.", ORDER),
  order_packed: util("mc_order_packed", "Your order {{1}} is packed and waiting for courier pickup.", ORDER),
  order_shipped: { ...util("mc_order_shipped", "Your order {{1}} has shipped. Track it at {{2}}", ["orderNumber", "link"]), sms: smsSpec("SHIPPED", ["orderNumber", "link"]) },
  order_delivered: { ...util("mc_order_delivered", "Your order {{1}} was delivered. Enjoy! Tell us how you liked it.", ORDER), sms: smsSpec("DELIVERED", ORDER) },
  order_cancelled: { sms: smsSpec("CANCELLED", ORDER), ...util("mc_order_cancelled", "Your order {{1}} has been cancelled. If you paid anything, it comes back to you: wallet refunds are instant, UPI/card/bank refunds take 5–7 working days.", ORDER) },
  order_rto: util("mc_order_rto", "We couldn't deliver order {{1}}. Our team will contact you.", ORDER),
  order_refunded: util("mc_order_refunded", "Refund for order {{1}} has been processed.", ORDER),
  order_ndr: util("mc_order_ndr", "We tried to deliver your Nutri Foodzee order but couldn't. {{1}}"),
  order_ndr_reattempt: util("mc_order_ndr_reattempt", "Delivery update from Nutri Foodzee: {{1}}"),

  // ---- Failed-payment recovery (src/lib/payments/paymentRecovery.ts) ----
  pay_reminder: util("mc_pay_reminder", "Your Nutri Foodzee order {{1}} isn't paid yet. Complete the payment here: {{2}} We're holding your items for a few more minutes.", ["orderNumber", "link"]),
  pay_lapsed: util("mc_pay_lapsed", "Your Nutri Foodzee order {{1}} wasn't placed because the payment didn't go through, so nothing was charged. If money was deducted, reply here and we'll sort it out. Your items are one tap away: {{2}}", ["orderNumber", "link"]),

  // ---- Store chat (src/lib/messaging/chat.ts): a staff reply after the visitor left the site ----
  chat_reply: util("mc_chat_reply", "Nutri Foodzee replied to your chat: {{1}} You can reply here on WhatsApp.", ["message"]),

  // ---- Local delivery by our own riders (src/lib/shipping/localDelivery.ts) ----
  order_confirmed_local: util("mc_order_confirmed_local", "Your Nutri Foodzee order {{1}} is confirmed. Our own delivery team will bring it on {{2}}.", ["orderNumber", "slot"]),
  order_cod_confirm_local: util("mc_order_cod_confirm_local", "Please reply YES to confirm your cash-on-delivery order {{1}}. Our own delivery team will bring it on {{2}}.", ["orderNumber", "slot"]),
  // The code is masked in the Messages log in production (secret), like login codes.
  delivery_otp: { ...util("mc_delivery_otp", "Your Nutri Foodzee order {{1}} is out for delivery with our own team. Share this code with our delivery person: {{2}}", ["orderNumber", "code"]), secret: true },
  local_delivery_missed: util("mc_local_delivery_missed", "We missed you with your Nutri Foodzee order {{1}} today. Reply to this message to pick a new delivery time.", ORDER),
  local_delivery_rescheduled: util("mc_local_delivery_rescheduled", "Your Nutri Foodzee order {{1}} will now be delivered by our own team on {{2}}.", ["orderNumber", "slot"]),

  // ---- Returns (notifyReturn) ----
  return_requested: util("mc_return_update", "Update on your Nutri Foodzee request {{1}}: {{2}}", RETURN),
  return_approved: util("mc_return_update", "Update on your Nutri Foodzee request {{1}}: {{2}}", RETURN),
  return_rejected: util("mc_return_update", "Update on your Nutri Foodzee request {{1}}: {{2}}", RETURN),
  return_pickup_scheduled: util("mc_return_update", "Update on your Nutri Foodzee request {{1}}: {{2}}", RETURN),
  return_picked_up: util("mc_return_update", "Update on your Nutri Foodzee request {{1}}: {{2}}", RETURN),
  return_received: util("mc_return_update", "Update on your Nutri Foodzee request {{1}}: {{2}}", RETURN),
  return_refunded: util("mc_return_update", "Update on your Nutri Foodzee request {{1}}: {{2}}", RETURN),
  return_replaced: util("mc_return_update", "Update on your Nutri Foodzee request {{1}}: {{2}}", RETURN),
  return_closed: util("mc_return_update", "Update on your Nutri Foodzee request {{1}}: {{2}}", RETURN),
  return_cancelled: util("mc_return_update", "Update on your Nutri Foodzee request {{1}}: {{2}}", RETURN),

  // ---- Subscriptions ----
  sub_pay_link: util("mc_subscription_pay", "Your Nutri Foodzee subscription box is ready: {{1}}"),
  sub_reminder: util("mc_subscription_reminder", "Nutri Foodzee subscription reminder: {{1}}"),
  sub_skipped_stock: util("mc_subscription_skipped", "Nutri Foodzee subscription update: {{1}}"),

  // ---- Recall, loyalty, stock ----
  batch_recall: util("mc_batch_recall", "Important safety notice from Nutri Foodzee: {{1}}"),
  points_earned: util("mc_points_earned", "Nutri Foodzee points update: {{1}}"),
  referral_reward: util("mc_referral_reward", "Nutri Foodzee referral reward: {{1}}"),
  tier_upgrade: util("mc_tier_upgrade", "Nutri Foodzee membership update: {{1}}"),
  birthday_bonus: mkt("mc_birthday_bonus", "{{1}} - Nutri Foodzee"),
  back_in_stock: mkt("mc_back_in_stock", "Back in stock at Nutri Foodzee: {{1}}"),
  // Service reply to the customer's own product question (Admin → Product questions).
  qa_answered: util("mc_qa_answered", "Nutri Foodzee: we've answered your question about {{1}}. See the answer here: {{2}}", ["name", "link"]),

  // ---- Gift cards and store wallet (src/lib/payments/giftCards.ts, src/lib/payments/wallet.ts) ----
  // Carries the gift card code: marked secret so the code is masked wherever the message is stored or logged.
  gift_card_received: {
    ...util("mc_gift_card_received", "🎁 You've received a Nutri Foodzee gift card! {{1}}"),
    secret: true,
  },
  gift_card_purchase: util("mc_gift_card_purchase", "Nutri Foodzee gift card update: {{1}}"),
  wallet_credit: util("mc_wallet_credit", "Nutri Foodzee wallet update: {{1}}"),

  // ---- Marketing (opt-out link is inside the message) ----
  welcome: mkt("mc_welcome", "Hi {{1}}, welcome to Nutri Foodzee! 🌾 Tasty millet food for the whole family, made in Tiruchengode. Start here: {{2}} Reply STOP to stop offers.", ["name", "link"]),
  cart_reminder_1: mkt("mc_cart_reminder_1", "Nutri Foodzee: {{1}}"),
  cart_reminder_2: mkt("mc_cart_reminder_2", "Nutri Foodzee: {{1}}"),
  review_followup: mkt("mc_review_request", "Nutri Foodzee: {{1}}"),
  reorder_reminder: mkt("mc_reorder_reminder", "Nutri Foodzee: {{1}}"),
  // Every broadcast ("broadcast:<id>") and its staff test send use these. For better approval
  // odds, create a dedicated template per campaign and map it here.
  broadcast: {
    category: "MARKETING",
    whatsapp: wa("mc_broadcast"),
    sms: { msg91TemplateId: process.env.MSG91_BROADCAST_TEMPLATE_ID ?? "", dltTemplateId: process.env.MSG91_BROADCAST_DLT_TEMPLATE_ID ?? "", params: ["message"] },
    sample: "Nutri Foodzee: {{1}}",
  },

  // ---- Privacy requests (src/lib/core/privacy.ts). The re-check code before a data download or account deletion
  // reuses login_otp (same DLT template). All five keys share one approved template. ----
  privacy_request_received: util("mc_privacy_update", "Nutri Foodzee privacy request update: {{1}}"),
  privacy_request_update: util("mc_privacy_update", "Nutri Foodzee privacy request update: {{1}}"),
  privacy_deletion_scheduled: util("mc_privacy_update", "Nutri Foodzee privacy request update: {{1}}"),
  privacy_deletion_cancelled: util("mc_privacy_update", "Nutri Foodzee privacy request update: {{1}}"),
  privacy_deletion_done: util("mc_privacy_update", "Nutri Foodzee privacy request update: {{1}}"),

  // ---- Staff and business accounts ----
  // Sent to the old number when a customer changes the mobile number on their account.
  phone_changed: util("mc_account_update", "Nutri Foodzee account update: {{1}}"),
  stock_alert: util("mc_staff_stock_alert", "Nutri Foodzee stock alert: {{1}}"),
  staff_new_order: util("mc_staff_new_order", "Nutri Foodzee new order: {{1}}"),
  staff_2fa_reset: util("mc_staff_security", "Nutri Foodzee Admin security notice: {{1}}"),
  b2b_approved: util("mc_b2b_update", "Nutri Foodzee business account update: {{1}}"),
  b2b_rejected: util("mc_b2b_update", "Nutri Foodzee business account update: {{1}}"),
  b2b_suspended: util("mc_b2b_update", "Nutri Foodzee business account update: {{1}}"),
  b2b_reactivated: util("mc_b2b_update", "Nutri Foodzee business account update: {{1}}"),
  b2b_quote_sent: util("mc_b2b_update", "Nutri Foodzee business account update: {{1}}"),
  b2b_team_invite: util("mc_b2b_update", "Nutri Foodzee business account update: {{1}}"),
  b2b_dues_overdue: util("mc_b2b_update", "Nutri Foodzee business account update: {{1}}"),
};

/** The spec for a key ("broadcast:abc" and "broadcast_test" share "broadcast"). */
/**
 * Tamil / Hindi WhatsApp templates. notify() uses one when the customer's saved language
 * (User.language, set from the storefront language switcher) has an entry here; otherwise English.
 *
 * TODO(owner): Meta approves templates PER LANGUAGE. For each key below, create the template in
 * WhatsApp Manager with the same name and language "ta" / "hi", with the same variables in the same
 * order as the English one, and only then add it here, e.g.
 *   order_shipped: { ta: { name: "mc_order_shipped", language: "ta" }, hi: { name: "mc_order_shipped", language: "hi" } },
 * Note: variables like {{1}} = "message" are filled with the English text we build today, so prefer
 * translating templates whose variables are only numbers / links (orderNumber, link, code, points).
 */
export const WHATSAPP_TRANSLATIONS: Record<string, Partial<Record<"ta" | "hi", { name: string; language: string }>>> = {};

/** The WhatsApp template for a message key in the customer's language when one is approved, else English. */
export function whatsappTemplateFor(key: string, language?: string | null) {
  const base = templateFor(key)?.whatsapp;
  if (!base) return undefined;
  const lang = language === "ta" || language === "hi" ? language : null;
  const tr = lang ? WHATSAPP_TRANSLATIONS[key.startsWith("broadcast:") ? "broadcast" : key]?.[lang] : undefined;
  return tr ? { ...base, name: tr.name, language: tr.language } : base;
}

export function templateFor(key: string): TemplateSpec | undefined {
  if (key.startsWith("broadcast:") || key === "broadcast_test") return MESSAGE_TEMPLATES.broadcast;
  return MESSAGE_TEMPLATES[key];
}

/** WhatsApp variables can't hold new lines, tabs or more than 4 spaces in a row; max 1024 chars. */
export const cleanParam = (s: string) =>
  s.replace(/\s*\n+\s*/g, " · ").replace(/\t/g, " ").replace(/ {2,}/g, " ").trim().slice(0, 1000);

const EXTRACT: Record<ParamName, (body: string) => string | undefined> = {
  message: (b) => b,
  code: (b) => /\b(\d{4,8})\b/.exec(b)?.[1],
  orderNumber: (b) => /\b([A-Z]{2,5}-\d{4,})\b/.exec(b)?.[1],
  returnNumber: (b) => /\b(RET-\d+)\b/.exec(b)?.[1],
  link: (b) => /https?:\/\/\S+/.exec(b)?.[0]?.replace(/[.,)]+$/, ""),
  name: () => undefined,
  slot: () => undefined, // always passed in vars, e.g. "Thu 5 Dec, 4–7 pm"
  points: (b) => /\b(\d+) (?:Club )?points\b/.exec(b)?.[1],
};

/** Values for the template's variables, or the name of the first one we couldn't fill. */
export function resolveParams(names: ParamName[], body: string, vars?: Record<string, string>): { values: string[] } | { missing: string } {
  const values: string[] = [];
  for (const n of names) {
    const v = vars?.[n] ?? EXTRACT[n](body);
    if (!v || !v.trim()) return { missing: n };
    values.push(cleanParam(v));
  }
  return { values };
}
