import { db } from "@/lib/core/db";
import { createShipmentForOrder } from "@/lib/shipping/courier";
import { shippingRuleFor } from "@/lib/shipping/shippingRules";

export type Serviceability = { serviceable: boolean; codAllowed: boolean; etaDays: number | null; zone: string | null };

/**
 * Pincode check. Phase 1 uses a table of 3-digit pincode prefixes seeded from the
 * courier's serviceable list. Replace with the Shiprocket serviceability API when keys are available.
 */
export async function checkPincode(pincode: string): Promise<Serviceability> {
  if (!/^[1-9]\d{5}$/.test(pincode)) return { serviceable: false, codAllowed: false, etaDays: null, zone: null };
  const [row, rule] = await Promise.all([db.serviceable.findUnique({ where: { pincodePrefix: pincode.slice(0, 3) } }), shippingRuleFor(pincode)]);
  // A location-based shipping rule can switch COD off for its pincodes or states (src/lib/shipping/shippingRules.ts).
  // "Don't deliver here" rule (Admin → Shipping rules): checkout refuses these places.
  if (rule?.noDelivery) return { serviceable: false, codAllowed: false, etaDays: null, zone: null };
  const ruleCod = !rule?.codOff;
  if (row) return { serviceable: true, codAllowed: row.codAllowed && ruleCod, etaDays: row.etaDays, zone: row.zone };
  // Default: national delivery, prepaid and COD, 5–7 days.
  return { serviceable: true, codAllowed: ruleCod, etaDays: 7, zone: "NATIONAL" };
}

export function etaDate(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
}

/**
 * Books a courier for an order (Shiprocket when its keys are set, the built-in test courier in development).
 * Only books the parcel: it doesn't change the order. To book and mark shipped in one go use
 * shipOrder() from "@/lib/shipping/courier/ship".
 */
export async function bookShipment(orderNumber: string) {
  const order = await db.order.findUnique({ where: { number: orderNumber }, select: { id: true } });
  if (!order) throw new Error(`Order ${orderNumber} not found`);
  return createShipmentForOrder(order.id);
}

export { INDIAN_STATES } from "@/lib/core/indianStates";
