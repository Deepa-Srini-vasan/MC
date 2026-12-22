/**
 * Store chat: pure rules shared by the widget, the API and the admin inbox (no database here, so
 * client components can import it). The database side is src/lib/messaging/chat.ts.
 */

export const CHAT_LIMITS = {
  bodyMax: 1000,
  nameMax: 60,
  /** A thread stops taking messages after this many (staff can still close it; the visitor can start a new one). */
  threadMaxMessages: 300,
  /** Customer messages per thread per hour. */
  customerPerHour: 30,
  /** Widget polling while the panel is open, and while closed with a recent chat. */
  pollOpenMs: 4_000,
  pollClosedMs: 60_000,
} as const;

/** Visitor has been away this long before a staff reply also goes out by WhatsApp. */
export const AWAY_AFTER_MS = 3 * 60_000;
/** At most one "we've replied" WhatsApp per chat in this window. */
export const REPLY_ALERT_GAP_MS = 12 * 3_600_000;
/** Open chats with no message for this long are closed by the daily job (unless a reply is still owed). */
export const IDLE_CLOSE_MS = 3 * 86_400_000;
export const MIN_RETENTION_DAYS = 30;

export type ChatFrom = "CUSTOMER" | "STAFF";
export type ChatMessageView = { id: string; from: ChatFrom; body: string; staffName: string | null; at: string };

/** Trims, drops control characters (keeps line breaks), squeezes blank lines and caps the length. */
export function cleanBody(raw: string, max: number = CHAT_LIMITS.bodyMax): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f​-‏‪-‮⁦-⁩]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max)
    .trim();
}

/** Hour of the day in India (IST, no daylight saving), with minutes as a fraction. */
export function istHour(now: Date): number {
  const ist = new Date(now.getTime() + 330 * 60_000);
  return ist.getUTCHours() + ist.getUTCMinutes() / 60;
}

/** Whether staff answer chats right now. open == close means never; open > close spans midnight. */
export function isOnline(now: Date, openHour: number, closeHour: number): boolean {
  const o = Math.max(0, Math.min(24, openHour));
  const c = Math.max(0, Math.min(24, closeHour));
  if (o === c) return false;
  const h = istHour(now);
  return o < c ? h >= o && h < c : h >= o || h < c;
}

const STOP = new Set(["the", "and", "for", "you", "your", "can", "how", "what", "when", "where", "why", "does", "did", "are", "is", "do", "my", "i", "a", "an", "to", "of", "in", "on", "it", "me", "we", "be", "or", "with", "from", "this", "that", "have", "has", "will", "there", "any", "get"]);

/** Search words from what the visitor typed: lower-case, punctuation removed, stop words dropped. Works for Tamil and Hindi script too. */
export function searchWords(q: string): string[] {
  return [...new Set(q.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length >= 2 && !STOP.has(w)))];
}

/**
 * Store FAQ answers that match what the visitor is typing, best first. A word in the question
 * counts double; at least one word must hit the question, so long answers don't match everything.
 */
export function matchFaqs<T extends { question: string; answer: string }>(query: string, items: T[], max = 3): T[] {
  const words = searchWords(query);
  if (!words.length) return [];
  return items
    .map((it, i) => {
      const q = it.question.toLowerCase();
      const a = it.answer.toLowerCase();
      let inQ = 0, inA = 0;
      for (const w of words) { if (q.includes(w)) inQ++; else if (a.includes(w)) inA++; }
      return { it, i, inQ, score: inQ * 2 + inA };
    })
    .filter((x) => x.inQ > 0)
    .sort((x, y) => y.score - x.score || x.i - y.i)
    .slice(0, max)
    .map((x) => x.it);
}

/** Whether a staff reply should also go to the visitor's WhatsApp: they gave a number, aren't looking, and weren't told recently. */
export function shouldAlertReply(t: { phone: string | null; customerSeenAt: Date | null; replyAlertAt: Date | null }, now: Date): boolean {
  if (!t.phone || !/^[6-9]\d{9}$/.test(t.phone)) return false;
  if (t.customerSeenAt && +now - +t.customerSeenAt < AWAY_AFTER_MS) return false;
  return !t.replyAlertAt || +now - +t.replyAlertAt >= REPLY_ALERT_GAP_MS;
}

/** Safe path to remember where a chat started (no query string, which may hold search terms). */
export function cleanPage(p: unknown): string | null {
  if (typeof p !== "string" || !p.startsWith("/") || p.startsWith("//")) return null;
  return p.split(/[?#]/)[0].slice(0, 200) || null;
}
