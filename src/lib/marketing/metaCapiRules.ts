/**
 * Meta Conversions API: the server-side copy of the browser pixel's Purchase (QA-013).
 * Pure helpers (no database, no network) so they can be tested; sending is in src/lib/marketing/metaCapi.ts.
 *
 * Privacy: only for orders where the customer accepted analytics cookies at checkout (the same
 * rule as the browser pixel). Phone, email and the user id are sent SHA-256 hashed, as Meta requires;
 * the browser cookies, IP and user agent are kept on the order only until the event is sent.
 */
import { createHash } from "node:crypto";

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Meta's normalisation: digits with the country code for phones, lower-case trimmed email. */
export const hashPhone = (phone: string) => {
  const d = phone.replace(/\D/g, "");
  const full = d.length === 10 ? `91${d}` : d;
  return full.length >= 11 ? sha256(full) : null;
};
export const hashEmail = (email: string | null | undefined) => (email && email.includes("@") ? sha256(email.trim().toLowerCase()) : null);

/** Browser details captured at checkout (only with analytics consent). */
export type AdMatch = { fbp?: string; fbc?: string; ip?: string; ua?: string };

export function parseAdMatch(raw: string | null | undefined): AdMatch | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== "object") return null;
    const s = (x: unknown, max: number) => (typeof x === "string" && x.length <= max ? x : undefined);
    return { fbp: s(v.fbp, 200), fbc: s(v.fbc, 500), ip: s(v.ip, 64), ua: s(v.ua, 500) };
  } catch {
    return null;
  }
}

type OrderLike = {
  number: string; userId: string; totalPaise: number; createdAt: Date; shipPhone: string; shipPincode: string; shipCity: string; shipState: string;
  items: { variantId: string; qty: number; unitPaise: number; isFreeGift?: boolean }[];
};

/**
 * The Purchase event. event_id is the order number: the browser pixel sends the same eventID,
 * so Meta counts the order once when both arrive.
 */
export function purchaseEvent(o: OrderLike, email: string | null | undefined, m: AdMatch, siteUrl: string, now = new Date()) {
  const user_data: Record<string, unknown> = {
    external_id: [sha256(o.userId)],
    country: [sha256("in")],
    zp: [sha256(o.shipPincode.trim())],
    ct: [sha256(o.shipCity.toLowerCase().replace(/[^a-z]/g, ""))],
    st: [sha256(o.shipState.toLowerCase().replace(/[^a-z]/g, ""))],
  };
  const ph = hashPhone(o.shipPhone);
  if (ph) user_data.ph = [ph];
  const em = hashEmail(email);
  if (em) user_data.em = [em];
  if (m.fbp) user_data.fbp = m.fbp;
  if (m.fbc) user_data.fbc = m.fbc;
  if (m.ip) user_data.client_ip_address = m.ip;
  if (m.ua) user_data.client_user_agent = m.ua;
  const items = o.items.filter((i) => !i.isFreeGift);
  return {
    event_name: "Purchase",
    event_time: Math.floor(Math.min(now.getTime(), o.createdAt.getTime() + 7 * 86400_000) / 1000),
    event_id: o.number,
    action_source: "website",
    event_source_url: `${siteUrl.replace(/\/$/, "")}/order/${o.number}`,
    user_data,
    custom_data: {
      currency: "INR",
      value: o.totalPaise / 100,
      content_type: "product",
      content_ids: items.map((i) => i.variantId),
      contents: items.map((i) => ({ id: i.variantId, quantity: i.qty, item_price: i.unitPaise / 100 })),
      num_items: items.reduce((s, i) => s + i.qty, 0),
      order_id: o.number,
    },
  };
}
