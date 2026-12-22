/**
 * Local delivery slots: the pure rules (no database), shared by checkout, the order transaction,
 * the admin pages and src/lib/shipping/localSlots.test.ts. Every date and cut-off is worked out in India
 * time (IST, UTC+5:30) whatever the server's own time zone is.
 *
 * A slot template repeats on some days of the week (0 = Sunday) between startMin and endMin
 * (minutes after midnight IST). Booking for a given date closes `leadMinutes` before the slot
 * starts (e.g. the 9–12 slot with 60 minutes lead closes at 8:00 that morning). A slot is full when
 * `capacity` non-cancelled orders are booked into it for that date.
 */

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

export type SlotTemplate = { id: string; startMin: number; endMin: number; days: string; capacity: number; leadMinutes: number; active: boolean };

/** Why a slot can't be booked (null = bookable). */
export type SlotProblem = "UNKNOWN" | "INACTIVE" | "DATE" | "RANGE" | "DAY" | "HOLIDAY" | "CUTOFF" | "FULL";

/** "YYYY-MM-DD", minutes after midnight and day of week (0 = Sunday), all in IST. */
export function istParts(d: Date) {
  const t = new Date(+d + IST_OFFSET_MS);
  return { ymd: t.toISOString().slice(0, 10), minutes: t.getUTCHours() * 60 + t.getUTCMinutes(), dow: t.getUTCDay() };
}

export const isYmd = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** IST calendar date + n days. */
export function addDays(ymd: string, n: number) {
  return new Date(Date.parse(`${ymd}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

export const dowOf = (ymd: string) => new Date(`${ymd}T00:00:00Z`).getUTCDay();

/** The instant (UTC Date) at `min` minutes after midnight IST on `ymd`. */
export function istInstant(ymd: string, min: number) {
  return new Date(Date.parse(`${ymd}T00:00:00Z`) - IST_OFFSET_MS + min * 60_000);
}

export function parseDays(days: string) {
  return new Set(days.split(",").map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6));
}

/** When booking for this slot on this date closes. */
export const cutoffAt = (t: Pick<SlotTemplate, "startMin" | "leadMinutes">, ymd: string) => istInstant(ymd, t.startMin - Math.max(0, t.leadMinutes));

/**
 * Can this slot be booked on this date now? `days` is how many days ahead are offered (today counts
 * as day 0, so 3 = today + the next 2 days). Capacity is checked against `booked` (non-cancelled orders).
 */
export function slotProblem(
  t: SlotTemplate | null | undefined,
  ymd: string,
  ctx: { now: Date; days: number; holidays: Set<string>; booked: number },
): SlotProblem | null {
  if (!t) return "UNKNOWN";
  if (!t.active) return "INACTIVE";
  if (!isYmd(ymd)) return "DATE";
  const today = istParts(ctx.now).ymd;
  if (ymd < today || ymd > addDays(today, Math.max(1, ctx.days) - 1)) return "RANGE";
  if (!parseDays(t.days).has(dowOf(ymd))) return "DAY";
  if (ctx.holidays.has(ymd)) return "HOLIDAY";
  if (+ctx.now >= +cutoffAt(t, ymd)) return "CUTOFF";
  if (ctx.booked >= t.capacity) return "FULL";
  return null;
}

export const bookingKey = (ymd: string, slotId: string) => `${ymd}|${slotId}`;

export type SlotOption = { date: string; slotId: string; startMin: number; endMin: number; booked: number; capacity: number; full: boolean };
export type SlotDay = { date: string; slots: SlotOption[] };

/**
 * The slots to show at checkout for the next `days` days: past cut-off, holiday and off-day slots
 * are left out; full ones are kept (shown greyed out) with full = true. Days with nothing left are dropped.
 */
export function listSlotDays(
  templates: SlotTemplate[],
  ctx: { now: Date; days: number; holidays: Set<string>; booked: Map<string, number> },
): SlotDay[] {
  const today = istParts(ctx.now).ymd;
  const sorted = templates.filter((t) => t.active).sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  const out: SlotDay[] = [];
  for (let i = 0; i < Math.max(1, ctx.days); i++) {
    const date = addDays(today, i);
    const slots: SlotOption[] = [];
    for (const t of sorted) {
      const booked = ctx.booked.get(bookingKey(date, t.id)) ?? 0;
      const p = slotProblem(t, date, { now: ctx.now, days: ctx.days, holidays: ctx.holidays, booked });
      if (p && p !== "FULL") continue;
      slots.push({ date, slotId: t.id, startMin: t.startMin, endMin: t.endMin, booked, capacity: t.capacity, full: p === "FULL" });
    }
    if (slots.length) out.push({ date, slots });
  }
  return out;
}

/** True when at least one slot can still be booked. */
export const anyOpenSlot = (days: SlotDay[]) => days.some((d) => d.slots.some((s) => !s.full));

// ---------- Labels ----------

/** 540 → "9 am", 750 → "12:30 pm", 0 → "12 am". */
function clock(min: number, withSuffix = true) {
  const h24 = Math.floor(min / 60) % 24;
  const m = min % 60;
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h}${m ? `:${String(m).padStart(2, "0")}` : ""}${withSuffix ? (h24 < 12 ? " am" : " pm") : ""}`;
}

/** "9 am–12 pm", "4–7 pm" (one suffix when both ends are in the same half of the day). */
export function timeRange(startMin: number, endMin: number) {
  const sameHalf = (startMin < 720 && endMin < 720) || (startMin >= 720 && endMin >= 720);
  return sameHalf ? `${clock(startMin, false)}–${clock(endMin)}` : `${clock(startMin)}–${clock(endMin)}`;
}

/** "Thu 5 Dec" for an IST date. */
export function dayLabel(ymd: string, locale = "en-IN") {
  const s = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${ymd}T00:00:00Z`));
  return locale.startsWith("en") ? s.replace(",", "") : s;
}

/** "Thu 5 Dec, 4–7 pm" */
export const slotLabel = (ymd: string, startMin: number, endMin: number, locale = "en-IN") => `${dayLabel(ymd, locale)}, ${timeRange(startMin, endMin)}`;

/** "HH:mm" → minutes, or null. */
export function parseClock(v: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const h = Number(m[1]), mm = Number(m[2]);
  return h <= 23 && mm <= 59 ? h * 60 + mm : null;
}
export const toClock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

// ---------- Address changes ----------

/**
 * A customer's new delivery address must not move the order between our own delivery and the
 * courier (different charge, different promise). LOCAL orders must stay in the local area; a
 * COURIER order may not move to a different pincode that we now deliver ourselves.
 */
export function deliveryModeChangeRefused(order: { deliveryMode: string; shipPincode: string }, newPincode: string, newIsLocal: boolean) {
  if (order.deliveryMode === "LOCAL") return !newIsLocal;
  return newPincode !== order.shipPincode && newIsLocal;
}

// ---------- Proof of delivery ----------

export const OTP_MAX_TRIES = 5;
export const FAIL_REASONS = ["NOT_AVAILABLE", "REFUSED", "WRONG_ADDRESS"] as const;
export type FailReason = (typeof FAIL_REASONS)[number];
export const FAIL_REASON_LABEL: Record<string, string> = {
  NOT_AVAILABLE: "Customer not available",
  REFUSED: "Customer refused",
  WRONG_ADDRESS: "Wrong / incomplete address",
};

/** A random 4-digit code (1000–9999) from a uniform random number in [0, 1). */
export const otpFrom = (r: number) => String(1000 + Math.floor(Math.min(Math.max(r, 0), 0.999999) * 9000));

/** Compares a typed code with the stored one (digits only, constant-time over 4 characters). */
export function otpMatches(stored: string | null | undefined, typed: string) {
  const a = (stored ?? "").padEnd(4, "x");
  const b = typed.replace(/\D/g, "").padEnd(4, "y").slice(0, 8);
  if (!stored || b.length !== a.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
