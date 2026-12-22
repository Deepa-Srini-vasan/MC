import { db } from "@/lib/core/db";
import { lookupPincode } from "@/lib/shipping/pincodeDirectory";
import { pickRule, type RuleLike } from "@/lib/shipping/shippingRuleMatch";

export * from "@/lib/shipping/shippingRuleMatch";

/**
 * Location-based shipping rules (Admin → Shipping → Delivery fees by location). Pure matching is in
 * ./shippingRuleMatch. The state comes from the address when we have it, otherwise from the pincode
 * (India Post directory, or the best guess from its first digits).
 */
// A server started before the ShippingRule table existed has an older database client without it: treat that
// as "no rules" so carts keep pricing with the usual fee until the server restarts.
const table = () => (db as Partial<typeof db>).shippingRule;

export const listShippingRules = async () => (await table()?.findMany({ orderBy: [{ active: "desc" }, { createdAt: "asc" }] }).catch(() => [])) ?? [];

/** The rule for a delivery address, or null for the store's usual fee. One small query; no rules = no lookup. */
export async function shippingRuleFor(pincode: string, state?: string | null): Promise<RuleLike | null> {
  if (!/^[1-9]\d{5}$/.test(pincode)) return null;
  const rules = (await table()?.findMany({ where: { active: true } }).catch(() => [])) ?? [];
  if (!rules.length) return null;
  const st = state?.trim() || (rules.some((r) => r.kind === "STATE") ? (await lookupPincode(pincode)).state : null);
  return pickRule(rules, pincode, st);
}
