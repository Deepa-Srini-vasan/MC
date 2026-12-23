/**
 * What the live tracking panel shows for an order (order page and Track page). Pure rules, no database.
 * Courier orders have five steps; our own delivery goes straight from packed to out for delivery.
 */
export type LiveStep = "CONFIRMED" | "PACKED" | "SHIPPED" | "OUT_FOR_DELIVERY" | "DELIVERED";
export type LiveHeadline = LiveStep | "PROBLEM" | "RETURNING";

type LiveOrder = {
  status: string; deliveryMode: string; needsReschedule: boolean; outForDeliveryAt: Date | null; deliveredAt: Date | null;
  events: { status: string; createdAt: Date }[]; // oldest first
  shipmentEvents: { code: string | null; at: Date }[];
};

export type LiveTracking = { headline: LiveHeadline; steps: { step: LiveStep; state: "done" | "now" | "todo"; at: Date | null }[] };

/** Null when the order isn't on its way (awaiting payment, cancelled, returned…): the plain status is shown instead. */
export function liveTracking(o: LiveOrder): LiveTracking | null {
  if (!["CONFIRMED", "PACKED", "SHIPPED", "DELIVERED"].includes(o.status)) return null;
  const local = o.deliveryMode === "LOCAL";
  const order: LiveStep[] = local ? ["CONFIRMED", "PACKED", "OUT_FOR_DELIVERY", "DELIVERED"] : ["CONFIRMED", "PACKED", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED"];
  // Scans without a code are courier remarks; only milestones decide where the parcel is.
  const scans = (local ? [] : o.shipmentEvents).filter((e) => e.code).sort((a, b) => +b.at - +a.at);
  const last = scans[0]?.code ?? null;

  let now = o.status as LiveStep;
  if (o.status === "SHIPPED" && (local || last === "OUT_FOR_DELIVERY")) now = "OUT_FOR_DELIVERY";
  let headline: LiveHeadline = now;
  if (o.status === "SHIPPED") {
    if (last === "RTO_INITIATED" || last === "RTO_DELIVERED") headline = "RETURNING";
    else if (last === "NDR" || (local && o.needsReschedule)) headline = "PROBLEM";
  }

  const eventAt = (s: string) => o.events.find((e) => e.status === s)?.createdAt ?? null;
  const at: Record<LiveStep, Date | null> = {
    CONFIRMED: eventAt("CONFIRMED"),
    PACKED: eventAt("PACKED"),
    SHIPPED: eventAt("SHIPPED"),
    OUT_FOR_DELIVERY: local ? o.outForDeliveryAt : scans.find((e) => e.code === "OUT_FOR_DELIVERY")?.at ?? null,
    DELIVERED: o.deliveredAt ?? eventAt("DELIVERED"),
  };
  const reached = order.indexOf(now);
  return {
    headline,
    steps: order.map((step, i) => {
      const state = i < reached || now === "DELIVERED" ? "done" : i === reached ? "now" : "todo";
      return { step, state, at: state === "todo" ? null : at[step] };
    }),
  };
}

/** How often an open tracking page checks again, in ms. Null once nothing more will change. */
export function refreshEvery(status: string, headline: LiveHeadline | null): number | null {
  if (["DELIVERED", "CANCELLED", "REFUNDED", "RTO", "RETURN_REQUESTED"].includes(status)) return null;
  return headline === "OUT_FOR_DELIVERY" ? 20_000 : 60_000;
}
