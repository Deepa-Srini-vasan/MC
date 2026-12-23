import test from "node:test";
import assert from "node:assert/strict";
import { liveTracking, refreshEvery } from "@/lib/orders/liveTracking";

const at = (h: number) => new Date(Date.UTC(2026, 11, 20, h));
const base: Parameters<typeof liveTracking>[0] = { status: "SHIPPED", deliveryMode: "COURIER", needsReschedule: false, outForDeliveryAt: null, deliveredAt: null, shipmentEvents: [],
  events: [{ status: "CONFIRMED", createdAt: at(1) }, { status: "PACKED", createdAt: at(2) }, { status: "PACKED", createdAt: at(3) }, { status: "SHIPPED", createdAt: at(4) }] };
const show = (o: Partial<typeof base> = {}) => {
  const r = liveTracking({ ...base, ...o });
  return r && `${r.headline}: ${r.steps.map((s) => `${s.step}=${s.state}`).join(" ")}`;
};

test("a shipped courier order is on its way, with the first time of each step", () => {
  assert.equal(show(), "SHIPPED: CONFIRMED=done PACKED=done SHIPPED=now OUT_FOR_DELIVERY=todo DELIVERED=todo");
  assert.deepEqual(liveTracking(base)!.steps[1].at, at(2));
});

test("the courier's newest milestone decides, whatever order the scans come in", () => {
  const ofd = { code: "OUT_FOR_DELIVERY", at: at(8) };
  assert.match(show({ shipmentEvents: [{ code: "IN_TRANSIT", at: at(6) }, ofd, { code: null, at: at(9) }] })!, /^OUT_FOR_DELIVERY: .*OUT_FOR_DELIVERY=now/);
  assert.match(show({ shipmentEvents: [ofd, { code: "NDR", at: at(10) }] })!, /^PROBLEM: .*SHIPPED=now OUT_FOR_DELIVERY=todo/);
  assert.match(show({ shipmentEvents: [{ code: "RTO_INITIATED", at: at(12) }, ofd] })!, /^RETURNING: /);
});

test("our own delivery has no courier step", () => {
  assert.equal(show({ deliveryMode: "LOCAL", outForDeliveryAt: at(5) }), "OUT_FOR_DELIVERY: CONFIRMED=done PACKED=done OUT_FOR_DELIVERY=now DELIVERED=todo");
  assert.match(show({ deliveryMode: "LOCAL", needsReschedule: true })!, /^PROBLEM: /);
  // Scans from an earlier courier booking don't count once our own team carries it.
  assert.match(show({ deliveryMode: "LOCAL", shipmentEvents: [{ code: "NDR", at: at(5) }] })!, /^OUT_FOR_DELIVERY: /);
});

test("a delivered order has every step done and stops checking", () => {
  assert.equal(show({ status: "DELIVERED", deliveredAt: at(11) }), "DELIVERED: CONFIRMED=done PACKED=done SHIPPED=done OUT_FOR_DELIVERY=done DELIVERED=done");
  assert.equal(refreshEvery("DELIVERED", "DELIVERED"), null);
  assert.equal(refreshEvery("CANCELLED", null), null);
});

test("orders that aren't on their way have no steps; open ones still check", () => {
  for (const status of ["PENDING_PAYMENT", "COD_CONFIRM", "CANCELLED", "RTO", "RETURN_REQUESTED", "REFUNDED"]) assert.equal(show({ status }), null);
  assert.equal(refreshEvery("PENDING_PAYMENT", null), 60_000);
  assert.equal(refreshEvery("SHIPPED", "OUT_FOR_DELIVERY"), 20_000);
});
