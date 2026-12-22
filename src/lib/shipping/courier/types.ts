/** Normalised shipment milestones, stored in ShipmentEvent.code. */
export const SHIPMENT_CODES = ["PICKED", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "NDR", "RTO_INITIATED", "RTO_DELIVERED"] as const;
export type ShipmentCode = (typeof SHIPMENT_CODES)[number];

export const SHIPMENT_CODE_LABEL: Record<ShipmentCode, string> = {
  PICKED: "Picked up",
  IN_TRANSIT: "In transit",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  NDR: "Delivery attempt failed",
  RTO_INITIATED: "Returning to us",
  RTO_DELIVERED: "Returned to us",
};

export type ProviderName = "SHIPROCKET" | "TEST";

export const PROVIDER_LABEL: Record<string, string> = { SHIPROCKET: "Shiprocket", TEST: "Test courier (development)" };

/** One tracking scan from the courier. `code` is null when the provider's text doesn't map to a milestone. */
export type TrackEvent = { code: ShipmentCode | null; status: string; location?: string | null; note?: string | null; at: Date };

/** What a provider needs to book a parcel. Money in paise, weight in grams. */
export type CourierOrder = {
  id: string;
  number: string;
  createdAt: Date;
  paymentMethod: string; // COD → collect cash; everything else is prepaid
  codAmountPaise: number; // amount the courier collects (0 for prepaid)
  totalPaise: number;
  shippingPaise: number;
  discountPaise: number; // coupon + points
  codFeePaise: number;
  weightGrams: number;
  ship: { name: string; phone: string; email: string | null; line1: string; line2: string | null; city: string; state: string; pincode: string };
  items: { name: string; sku: string; qty: number; unitPaise: number; hsn: string; gstRatePct: number }[];
};

/**
 * A courier company that can take this parcel, as the aggregator quotes it. `id` is what the provider needs to
 * book with it. Money in paise. `recommended` is the provider's own pick (Shiprocket's recommendation).
 */
export type CourierOption = { id: string; name: string; ratePaise: number; etaDays: number | null; cod: boolean; rating: number | null; recommended: boolean };

export type BookedShipment = { provider: ProviderName; shipmentId: string | null; awb: string; courier: string; trackingUrl: string | null };

/**
 * A reverse pickup: the courier collects a returned parcel from the customer and brings it to our warehouse.
 * Money in paise, weight in grams. `from` is the customer's address.
 */
export type ReturnPickupRequest = {
  returnNumber: string; // RET-10001, used as the provider's order id
  orderNumber: string;
  createdAt: Date;
  totalPaise: number; // value of the returned goods (for the courier's declared value)
  weightGrams: number;
  from: { name: string; phone: string; email: string | null; line1: string; line2: string | null; city: string; state: string; pincode: string };
  items: { name: string; sku: string; qty: number; unitPaise: number; hsn: string }[];
};

export type NdrActionKind = "REATTEMPT" | "RTO";
export type NdrActionOptions = { date?: Date | null; phone?: string | null; address?: string | null; note?: string | null };

/** Extra facts some providers need to answer a tracking call (the TEST provider simulates from them). */
export type TrackContext = { shippedAt?: Date | null; city?: string | null };

export interface CourierProvider {
  name: ProviderName;
  /** Books the parcel; with `courierId` (from courierOptions) it goes with that courier, else the provider picks. */
  createShipment(order: CourierOrder, courierId?: string | null): Promise<BookedShipment>;
  /** Courier companies that serve this parcel's pincode, weight and payment type, with price and delivery days. */
  courierOptions(order: CourierOrder): Promise<CourierOption[]>;
  track(awb: string, ctx?: TrackContext): Promise<TrackEvent[]>;
  ndrAction(awb: string, action: NdrActionKind, opts?: NdrActionOptions): Promise<void>;
  cancelShipment(awb: string): Promise<void>;
  /** Books a reverse pickup from the customer back to the warehouse. */
  createReturnPickup(r: ReturnPickupRequest): Promise<BookedShipment>;
}

/** An error whose message is safe and useful to show to staff. */
export class CourierError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CourierError";
  }
}

/** Plain-English message for any error thrown while talking to a courier. */
export function courierErrorMessage(e: unknown) {
  if (e instanceof CourierError) return e.message;
  if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) return "The courier didn't respond in time. Please try again in a minute.";
  if (e instanceof TypeError) return "Couldn't reach the courier service. Check the internet connection and try again.";
  return e instanceof Error ? e.message : "The courier request failed";
}
