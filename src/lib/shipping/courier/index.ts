import { db } from "@/lib/core/db";
import { shiprocketConfigured } from "@/lib/shipping/courier/config";
import { shiprocketProvider } from "@/lib/shipping/courier/shiprocket";
import { testProvider } from "@/lib/shipping/courier/testProvider";
import { CourierError, type BookedShipment, type CourierOption, type CourierOrder, type CourierProvider, type ReturnPickupRequest } from "@/lib/shipping/courier/types";

export * from "@/lib/shipping/courier/types";

const testAllowed = () => process.env.NODE_ENV !== "production";

/** Whether "book through the courier integration" can work at all (else staff must enter courier + AWB by hand). */
export function courierBookingAvailable(): boolean {
  return shiprocketConfigured() || testAllowed();
}

/** The provider used for new bookings: Shiprocket when its keys are set, else the TEST courier in development. */
export function activeProvider(): CourierProvider {
  if (shiprocketConfigured()) return shiprocketProvider;
  if (testAllowed()) return testProvider;
  throw new CourierError("Courier booking isn't set up yet (Shiprocket keys missing). Enter the courier name and AWB by hand instead.");
}

/** The provider an existing shipment was booked with, or null if it was entered by hand. */
export function providerFor(name: string | null | undefined): CourierProvider | null {
  if (name === "SHIPROCKET") return shiprocketProvider;
  if (name === "TEST") return testAllowed() ? testProvider : null;
  return null;
}

/** Loads an order with what a courier needs (address, items, weight). */
export async function loadCourierOrder(orderId: string): Promise<CourierOrder> {
  const o = await db.order.findUnique({
    where: { id: orderId },
    include: { user: { select: { email: true } }, items: { include: { variant: { select: { weightGrams: true } } } } },
  });
  if (!o) throw new CourierError("Order not found");
  if (o.deliveryMode === "LOCAL") throw new CourierError(`Order ${o.number} goes with our own delivery team, not a courier.`);
  const weightGrams = Math.max(100, o.items.reduce((s, i) => s + (i.variant.weightGrams || 0) * i.qty, 0));
  return {
    id: o.id,
    number: o.number,
    createdAt: o.createdAt,
    paymentMethod: o.paymentMethod,
    codAmountPaise: o.paymentMethod === "COD" ? Math.max(0, o.totalPaise - o.amountPaidPaise) : 0,
    totalPaise: o.totalPaise,
    shippingPaise: o.shippingPaise,
    discountPaise: o.discountPaise + o.pointsValuePaise,
    codFeePaise: o.codFeePaise,
    weightGrams,
    ship: { name: o.shipName, phone: o.shipPhone, email: o.user.email, line1: o.shipLine1, line2: o.shipLine2, city: o.shipCity, state: o.shipState, pincode: o.shipPincode },
    items: o.items.map((i) => ({ name: `${i.productName} ${i.variantLabel}`, sku: i.sku, qty: i.qty, unitPaise: i.unitPaise, hsn: i.hsnCode, gstRatePct: i.gstRatePct })),
  };
}

/** Books a parcel for an order with the active provider. Does not change the order. */
export async function createShipmentForOrder(orderId: string, courierId?: string | null, loaded?: CourierOrder): Promise<BookedShipment> {
  const provider = activeProvider();
  return provider.createShipment(loaded ?? (await loadCourierOrder(orderId)), courierId);
}

/** Courier companies the active provider offers for this order (pincode, weight, COD), with price and days. */
export async function courierOptionsForOrder(orderId: string, loaded?: CourierOrder): Promise<CourierOption[]> {
  return activeProvider().courierOptions(loaded ?? (await loadCourierOrder(orderId)));
}

/** Books a reverse pickup (customer → warehouse) with the active provider. Does not change the return. */
export async function bookReturnPickup(r: ReturnPickupRequest): Promise<BookedShipment> {
  return activeProvider().createReturnPickup(r);
}
