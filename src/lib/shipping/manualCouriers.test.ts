import { test } from "node:test";
import assert from "node:assert/strict";
import { manualCourierFor, manualTrackingUrl, trackingNeedsAwb } from "@/lib/shipping/courier/manualCouriers";

test("TPC is recognised however staff type it", () => {
  for (const s of ["The Professional Couriers", "TPC", "tpc", "Professional Courier", "TPC India"]) assert.equal(manualCourierFor(s)?.name, "The Professional Couriers", s);
  assert.equal(manualTrackingUrl("TPC"), "https://www.tpcindia.com/");
  assert.equal(trackingNeedsAwb(manualTrackingUrl("TPC")), true);
});

test("tracking link and the type-your-AWB hint", () => {
  assert.equal(manualTrackingUrl("ST Courier"), null);
  assert.equal(trackingNeedsAwb("https://shiprocket.co/tracking/123"), false);
  assert.equal(manualTrackingUrl("Delhivery"), null);
});
