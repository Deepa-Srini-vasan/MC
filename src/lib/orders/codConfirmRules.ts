import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Pure rules for confirming cash-on-delivery orders by WhatsApp reply, and for the reminder / auto-cancel
 * of COD orders nobody confirms. Database work is in src/lib/orders/codConfirm.ts.
 */

export type ReplyIntent = "YES" | "NO" | null;

// Kept short and exact so a chatty message ("yes but can you deliver tomorrow?") isn't taken as a bare yes
// unless it starts with one. Tamil and Hindi in script and in English letters.
const YES_WORDS = ["yes", "y", "yes confirm", "confirm", "confirmed", "ok", "okay", "yes please", "yep", "yeah", "haan", "ha", "han", "ji haan", "हाँ", "हां", "ஆம்", "aam", "sari", "சரி"];
const NO_WORDS = ["no", "n", "cancel", "cancel order", "nahi", "nahin", "नहीं", "இல்லை", "illai", "vendam", "வேண்டாம்"];

const clean = (s: string) =>
  s
    .normalize("NFC")
    .toLowerCase()
    .replace(/nfz-?\d{4,}/gi, " ") // order numbers are read separately
    .replace(/[.,!?'"()\-_*👍✅🙏]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

/** "YES" / "NO" when the reply is (or starts with) a clear yes or no; null otherwise (staff read it in chat). */
export function replyIntent(text: string): ReplyIntent {
  const t = clean(text);
  if (!t) return /👍|✅/u.test(text) ? "YES" : null;
  if (YES_WORDS.includes(t)) return "YES";
  if (NO_WORDS.includes(t)) return "NO";
  const first = t.split(" ").slice(0, 2);
  // "yes confirm my order", "no thanks": first word decides, but only for the plain English words.
  if (["yes", "confirm", "haan"].includes(first[0])) return "YES";
  if (["no", "cancel", "nahi"].includes(first[0]) && !t.includes("problem")) return "NO";
  return null;
}

/** Order numbers mentioned in the reply, e.g. "YES NFZ-100018" → ["NFZ-100018"]. */
export function orderNumbersIn(text: string): string[] {
  return [...new Set([...text.matchAll(/nfz-?(\d{4,})/gi)].map((m) => `NFZ-${m[1]}`))];
}

/**
 * Meta signs each webhook with HMAC-SHA256 of the raw body, using the app secret, in X-Hub-Signature-256
 * ("sha256=<hex>"). Returns false for a missing or wrong signature.
 */
export function signatureOk(rawBody: string, header: string | null, appSecret: string | undefined): boolean {
  if (!appSecret || !header?.startsWith("sha256=")) return false;
  const want = Buffer.from(createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex"));
  const got = Buffer.from(header.slice("sha256=".length));
  return want.length === got.length && timingSafeEqual(want, got);
}

export type InboundMessage = { id: string; from: string; text: string; at: Date };

type MetaPayload = {
  object?: string;
  entry?: { changes?: { field?: string; value?: { messages?: MetaMessage[] } }[] }[];
};
type MetaMessage = {
  id?: string;
  from?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  button?: { text?: string; payload?: string };
  interactive?: { button_reply?: { title?: string; id?: string }; list_reply?: { title?: string } };
};

/** Customer messages in a WhatsApp Cloud API webhook (text, quick-reply buttons, interactive replies). */
export function inboundMessages(payload: unknown): InboundMessage[] {
  const p = payload as MetaPayload;
  if (p?.object !== "whatsapp_business_account" || !Array.isArray(p.entry)) return [];
  const out: InboundMessage[] = [];
  for (const e of p.entry) {
    for (const c of e.changes ?? []) {
      for (const m of c.value?.messages ?? []) {
        const text = m.text?.body ?? m.button?.text ?? m.button?.payload ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? "";
        if (!m.id || !m.from || !text) continue;
        const secs = Number(m.timestamp);
        out.push({ id: m.id, from: m.from, text: text.slice(0, 500), at: Number.isFinite(secs) && secs > 0 ? new Date(secs * 1000) : new Date() });
      }
    }
  }
  return out;
}

/** Only COD orders placed this recently can be confirmed or cancelled by a reply. */
export const REPLY_WINDOW_MS = 7 * 24 * 3600_000;

/**
 * Which pending COD orders a reply applies to: the ones it names, else all of the customer's pending ones
 * (a customer replying YES to two confirmation messages means both). At most 5.
 */
export function ordersForReply<T extends { number: string }>(pending: T[], named: string[]): T[] {
  if (named.length) return pending.filter((o) => named.includes(o.number)).slice(0, 5);
  return pending.slice(0, 5);
}

/** What the COD follow-up job should do with an unconfirmed COD order of this age. */
export function codFollowupStep(ageHours: number, reminded: boolean, s: { codReminderHours: number; codAutoCancelHours: number }): "remind" | "cancel" | null {
  if (s.codAutoCancelHours > 0 && ageHours >= s.codAutoCancelHours) return "cancel";
  if (!reminded && s.codReminderHours > 0 && ageHours >= s.codReminderHours && (s.codAutoCancelHours <= 0 || s.codReminderHours < s.codAutoCancelHours)) return "remind";
  return null;
}

/** Note on the order event that marks the reminder as sent (the job reads it back so it reminds once). */
export const COD_REMINDER_NOTE = "COD confirmation reminder sent";
