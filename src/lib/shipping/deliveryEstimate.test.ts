import { test } from "node:test";
import assert from "node:assert/strict";
import { expectedDelivery } from "@/lib/shipping/deliveryEstimate";

const now = new Date("2026-12-14T06:00:00Z");
const base = { status: "CONFIRMED", deliveryMode: "COURIER", createdAt: new Date("2026-12-13T06:00:00Z"), shippedAt: null };

test("expected date: order date + pack day + delivery days, or from the ship date", () => {
  assert.equal(expectedDelivery(base, 4, now)?.toISOString(), "2026-12-18T06:00:00.000Z");
  assert.equal(expectedDelivery({ ...base, status: "SHIPPED", shippedAt: new Date("2026-12-14T00:00:00Z") }, 3, now)?.toISOString(), "2026-12-17T00:00:00.000Z");
});

test("no date when delivered, local, unknown or already past", () => {
  assert.equal(expectedDelivery({ ...base, status: "DELIVERED" }, 4, now), null);
  assert.equal(expectedDelivery({ ...base, deliveryMode: "LOCAL" }, 4, now), null);
  assert.equal(expectedDelivery(base, null, now), null);
  assert.equal(expectedDelivery({ ...base, createdAt: new Date("2026-12-01T00:00:00Z") }, 4, now), null);
});
