import { z } from "zod";

/**
 * Segment rules, labels and presets with no database access, so the admin editor (browser) can
 * use them too. Database queries live in ./segments.ts.
 */

export const VALID_PHONE = /^[6-9]\d{9}$/;

const ids = z.array(z.string().max(60)).max(200).default([]);
const days = z.number().int().min(1).max(3650);
const words = z.array(z.string().trim().min(1).max(40)).max(20).default([]);

const productMatch = { productIds: ids, categoryIds: ids, keywords: words };

export const RuleSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("tier"), tiers: z.array(z.enum(["MEMBER", "SILVER", "GOLD", "PLATINUM"])).min(1) }),
  z.object({ type: z.literal("orders"), min: z.number().int().min(0).optional(), max: z.number().int().min(0).optional() }),
  // Last counted order: more than `olderThanDays` ago and/or within the last `withinDays`. Never-ordered customers don't match.
  z.object({ type: z.literal("lastOrder"), olderThanDays: days.optional(), withinDays: days.optional() }),
  z.object({ type: z.literal("spend"), minPaise: z.number().int().min(0).optional(), maxPaise: z.number().int().min(0).optional() }),
  // Bought any of the products / categories / keyword matches, ever or in the last N days
  z.object({ type: z.literal("bought"), ...productMatch, withinDays: days.optional() }),
  // Did NOT buy any of them in the last N days (or ever, without days)
  z.object({ type: z.literal("notBought"), ...productMatch, withinDays: days.optional() }),
  z.object({ type: z.literal("neverOrdered") }),
  z.object({ type: z.literal("location"), pincodePrefixes: z.array(z.string().regex(/^\d{1,6}$/)).max(50).default([]), states: words }),
  z.object({ type: z.literal("diet"), prefs: z.array(z.string().max(40)).min(1) }),
  z.object({ type: z.literal("kids"), ages: z.array(z.string().max(10)).min(1) }),
  // 0 = "the month the message is sent in"
  z.object({ type: z.literal("birthdayMonth"), month: z.number().int().min(0).max(12) }),
  z.object({ type: z.literal("language"), languages: z.array(z.string().max(5)).min(1) }),
  z.object({ type: z.literal("subscribed"), value: z.boolean() }),
]);

export const SegmentSchema = z.object({
  rules: z.array(RuleSchema).max(20).default([]),
  includeB2B: z.boolean().default(false),
});

export type SegmentRule = z.infer<typeof RuleSchema>;
export type Segment = z.infer<typeof SegmentSchema>;
export type RuleType = SegmentRule["type"];

export const EMPTY_SEGMENT: Segment = { rules: [], includeB2B: false };

/** Parses stored/posted JSON. Invalid input gives an error message rather than throwing. */
export function parseSegment(input: unknown): { segment: Segment; error?: undefined } | { segment?: undefined; error: string } {
  let raw = input;
  if (typeof input === "string") {
    try {
      raw = input.trim() ? JSON.parse(input) : {};
    } catch {
      return { error: "The audience rules couldn't be read" };
    }
  }
  const r = SegmentSchema.safeParse(raw);
  if (!r.success) return { error: `Check the audience rules: ${r.error.issues[0]?.message ?? "invalid"}` };
  return { segment: r.data };
}

export const RULE_LABEL: Record<RuleType, string> = {
  tier: "Loyalty tier",
  orders: "Number of orders",
  lastOrder: "Last order",
  spend: "Lifetime spend",
  bought: "Bought",
  notBought: "Has not bought",
  neverOrdered: "Never ordered (signed up only)",
  location: "Pincode or state",
  diet: "Diet preference",
  kids: "Kids' age group",
  birthdayMonth: "Birthday month",
  language: "Language",
  subscribed: "Subscribe & save",
};

/** Saved starting points shown in the segment builder. */
export const SEGMENT_PRESETS: { key: string; label: string; hint: string; segment: Segment }[] = [
  { key: "lapsed60", label: "Lapsed 60+ days", hint: "Ordered before, but not in the last 60 days", segment: { includeB2B: false, rules: [{ type: "lastOrder", olderThanDays: 60 }] } },
  { key: "goldPlat", label: "Gold & Platinum", hint: "Your best customers by 12-month spend", segment: { includeB2B: false, rules: [{ type: "tier", tiers: ["GOLD", "PLATINUM"] }] } },
  {
    key: "ragi45",
    label: "Bought ragi, not in 45 days",
    hint: "Ragi buyers who may be running low",
    segment: {
      includeB2B: false,
      rules: [
        { type: "bought", productIds: [], categoryIds: [], keywords: ["Ragi", "ragi"] },
        { type: "notBought", productIds: [], categoryIds: [], keywords: ["Ragi", "ragi"], withinDays: 45 },
      ],
    },
  },
  { key: "never", label: "Never ordered", hint: "Signed up but haven't bought yet", segment: { includeB2B: false, rules: [{ type: "neverOrdered" }] } },
  { key: "bday", label: "Birthdays this month", hint: "Customers whose birthday falls in the sending month", segment: { includeB2B: false, rules: [{ type: "birthdayMonth", month: 0 }] } },
];

/** "98xxxxxx21" — enough to recognise a number without showing it. */
export const maskPhone = (p: string) => (p.length >= 4 ? `${p.slice(0, 2)}${"x".repeat(Math.max(0, p.length - 4))}${p.slice(-2)}` : "xxxx");

/** One-line plain-English summary of a segment, for lists. */
export function describeSegment(seg: Segment): string {
  if (!seg.rules.length) return "All customers who accept offers";
  const parts = seg.rules.map((r) => {
    switch (r.type) {
      case "tier": return `tier ${r.tiers.map((t) => t[0] + t.slice(1).toLowerCase()).join("/")}`;
      case "orders": return `${r.min ?? 0}${r.max != null ? `–${r.max}` : "+"} orders`;
      case "lastOrder": return [r.olderThanDays && `last order ${r.olderThanDays}+ days ago`, r.withinDays && `ordered in last ${r.withinDays} days`].filter(Boolean).join(", ") || "has ordered";
      case "spend": return `spent ${r.minPaise != null ? `₹${r.minPaise / 100}` : "₹0"}${r.maxPaise != null ? `–₹${r.maxPaise / 100}` : "+"}`;
      case "bought": return `bought ${[...new Set(r.keywords.map((k) => k.toLowerCase()))].join("/") || "selected items"}${r.withinDays ? ` in last ${r.withinDays} days` : ""}`;
      case "notBought": return `not bought ${[...new Set(r.keywords.map((k) => k.toLowerCase()))].join("/") || "selected items"}${r.withinDays ? ` in ${r.withinDays} days` : " ever"}`;
      case "neverOrdered": return "never ordered";
      case "location": return `in ${[...r.pincodePrefixes.map((p) => `${p}…`), ...r.states].join(", ")}`;
      case "diet": return `diet: ${r.prefs.join(", ")}`;
      case "kids": return `kids ${r.ages.join(", ")}`;
      case "birthdayMonth": return r.month === 0 ? "birthday this month" : `birthday in month ${r.month}`;
      case "language": return `language ${r.languages.join("/")}`;
      case "subscribed": return r.value ? "has a subscription" : "no subscription";
    }
  });
  return parts.join(" · ") + (seg.includeB2B ? " · incl. business buyers" : "");
}
