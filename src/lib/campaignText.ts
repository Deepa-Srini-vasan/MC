/** Broadcast message text helpers. No server imports, so the admin editor can use them for the live preview. */

export const OPT_OUT_LINE = "Reply STOP or tap {optout} to stop offers";
export const PLACEHOLDERS = ["first_name", "name", "points", "tier", "coupon", "link"] as const;
export const MESSAGE_MAX = 900;

const TIER_NAMES: Record<string, string> = { MEMBER: "Member", SILVER: "Silver", GOLD: "Gold", PLATINUM: "Platinum" };

export type PersonalData = { name: string | null; points: number; tier: string; coupon: string | null; link: string; optout: string };

/** Fills the placeholders and appends the compulsory opt-out line. */
export function renderMessage(template: string, d: PersonalData) {
  const full = (d.name ?? "").trim();
  const values: Record<string, string> = {
    first_name: full.split(/\s+/)[0] || "there",
    name: full || "there",
    points: String(d.points),
    tier: TIER_NAMES[d.tier] ?? "Member",
    coupon: d.coupon ?? "",
    link: d.link,
  };
  const body = template.replace(/\{(first_name|name|points|tier|coupon|link)\}/g, (_, k: string) => values[k] ?? "").replace(/[ \t]+\n/g, "\n").trim();
  return `${body}\n\n${OPT_OUT_LINE.replace("{optout}", d.optout)}`;
}

/** SMS parts: 160/153 characters for plain text, 70/67 when the text has Indian-language or other non-GSM characters. */
export function smsParts(text: string) {
  // eslint-disable-next-line no-control-regex
  const unicode = /[^\x00-\x7F₹]/.test(text) || text.includes("₹");
  const single = unicode ? 70 : 160;
  const multi = unicode ? 67 : 153;
  return { unicode, parts: text.length <= single ? 1 : Math.ceil(text.length / multi) };
}

/** Relative store path ("/c/ragi") or a full https:// address. Returns an error message or null. */
export function checkLink(link: string) {
  if (!link) return null;
  if (/\s/.test(link)) return "The link can't contain spaces";
  if (link.startsWith("/")) return link.startsWith("//") ? "Start store links with a single /" : null;
  try {
    const u = new URL(link);
    return u.protocol === "https:" ? null : "Links must start with / (a store page) or https://";
  } catch {
    return "Links must start with / (a store page) or https://";
  }
}
