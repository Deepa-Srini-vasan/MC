import type { Order } from "@prisma/client";
import { expectedDelivery } from "@/lib/shipping/deliveryEstimate";
import { checkPincode } from "@/lib/shipping/shipping";
import { shippingRuleFor } from "@/lib/shipping/shippingRules";

/** "Expected by" date for a customer's order, from the pincode's delivery days (or the express days of its shipping rule). */
export async function orderEta(o: Pick<Order, "status" | "deliveryMode" | "createdAt" | "shippedAt" | "express" | "shipPincode" | "shipState">): Promise<Date | null> {
  if (o.deliveryMode === "LOCAL") return null;
  const days = o.express ? (await shippingRuleFor(o.shipPincode, o.shipState))?.expressEtaDays ?? null : (await checkPincode(o.shipPincode)).etaDays;
  return expectedDelivery(o, days);
}
