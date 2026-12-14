/**
 * Couriers booked outside the store (no API): staff book the parcel with the courier, then type the courier name and
 * AWB when marking the order shipped. The client ships with The Professional Couriers (TPC, tpcindia.com; decided
 * 14 Dec). TPC has no public booking or tracking API, so its parcels go this way. Customers get a "Track on courier site" link; for couriers whose tracking
 * page is a form (no deep link), the order page also tells them to type the tracking number there.
 */
export type ManualCourier = { name: string; trackUrl: string; awbInForm: boolean; match: RegExp };

export const MANUAL_COURIERS: ManualCourier[] = [
  // TPC's tracking is the search box on its home page (no per-consignment link), so customers type the number there.
  { name: "The Professional Couriers", trackUrl: "https://www.tpcindia.com/", awbInForm: true, match: /^\s*(tpc|the\s*professional\s*couriers?|professional\s*couriers?)(\s*india)?\s*$/i },
  { name: "India Post", trackUrl: "https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx", awbInForm: true, match: /^\s*(india\s*post|speed\s*post)\s*$/i },
];

/** The known courier for what staff typed (case and spacing ignored), or null. */
export const manualCourierFor = (typed: string | null | undefined) => (typed ? MANUAL_COURIERS.find((c) => c.match.test(typed)) ?? null : null);

/** Tracking page for a manually booked courier, or null when it's not one we know. */
export const manualTrackingUrl = (typed: string | null | undefined) => manualCourierFor(typed)?.trackUrl ?? null;

/** True when the tracking link is a page where the customer must type the AWB themselves. */
export const trackingNeedsAwb = (url: string | null | undefined) => !!url && MANUAL_COURIERS.some((c) => c.awbInForm && c.trackUrl === url);
