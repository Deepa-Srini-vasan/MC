/** India time helpers for datetime-local inputs (browser-safe, no dependencies). */
const IST_OFFSET_MS = 330 * 60_000;

/** Date → "YYYY-MM-DDTHH:mm" in IST, for <input type="datetime-local">. */
export function toIstInput(d: Date | string | null | undefined) {
  if (!d) return "";
  const t = new Date(d);
  if (isNaN(+t)) return "";
  return new Date(+t + IST_OFFSET_MS).toISOString().slice(0, 16);
}

/** "YYYY-MM-DDTHH:mm" (IST) → Date; "" → null; anything else → undefined (invalid). */
export function fromIstInput(v: string): Date | null | undefined {
  const s = v.trim();
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return undefined;
  const d = new Date(`${s}:00+05:30`);
  return isNaN(+d) ? undefined : d;
}

/** "5 Dec, 10:00" in IST (adds the year when it isn't this year). */
export function istShort(d: Date) {
  const sameYear = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", year: "numeric" }).format(d) === new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", year: "numeric" }).format(new Date());
  const date = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) }).format(d);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return `${date}, ${time}`;
}
