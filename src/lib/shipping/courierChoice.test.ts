/**
 * Courier choice rules (src/lib/shipping/courierChoice.ts) and the test courier's options.
 * Run: npx tsx --test src/lib/shipping/courierChoice.test.ts   (no database needed)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { courierKey, parseBlocked, pickCourier, type ChoiceContext, type CourierStat } from "@/lib/shipping/courierChoice";
import type { CourierOption } from "@/lib/shipping/courier/types";
import { testCourierOptions } from "@/lib/shipping/courier/testProvider";

const opt = (id: string, name: string, rate: number, eta: number | null, over: Partial<CourierOption> = {}): CourierOption => ({ id, name, ratePaise: rate, etaDays: eta, cod: true, rating: null, recommended: false, ...over });
const options = [
  opt("1", "Delhivery Surface", 5200, 5, { recommended: true }),
  opt("2", "Blue Dart Air", 9800, 2),
  opt("3", "Xpressbees", 4600, 6, { cod: false }),
  opt("4", "Ekart", 6100, 3),
];
const ctx = (over: Partial<ChoiceContext> = {}): ChoiceContext => ({ rule: 0, cod: false, blocked: [], stats: new Map(), maxRtoPct: 0, ...over });

test("each rule picks as described", () => {
  assert.equal(pickCourier(options, ctx({ rule: 0 })).option?.id, "1");
  assert.equal(pickCourier(options, ctx({ rule: 1 })).option?.id, "3");
  assert.equal(pickCourier(options, ctx({ rule: 2 })).option?.id, "2");
  // Best value: within a day of the fastest (2) → Blue Dart (2) or Ekart (3); Ekart is cheaper.
  const bv = pickCourier(options, ctx({ rule: 3 }));
  assert.equal(bv.option?.id, "4");
  assert.equal(bv.reason, "Best value of 4: ₹61, ~3 days");
});

test("COD orders skip couriers that don't collect cash", () => {
  const c = pickCourier(options, ctx({ rule: 1, cod: true }));
  assert.equal(c.option?.id, "1");
  assert.deepEqual(c.skipped, [{ name: "Xpressbees", why: "doesn't collect cash on delivery" }]);
});

test("blocked names match by containing, in any case", () => {
  assert.deepEqual(parseBlocked("Delhivery\n blue  DART, x"), ["delhivery", "blue dart"]);
  const c = pickCourier(options, ctx({ rule: 0, blocked: parseBlocked("delhivery") }));
  assert.equal(c.option?.id, "3");
  assert.match(c.reason, /own pick was left out/);
});

test("RTO limit counts only with enough of our own shipments", () => {
  const stats = new Map<string, CourierStat>([
    [courierKey("Ekart"), { shipped: 20, delivered: 14, rto: 6, avgDays: 3 }], // 30%
    [courierKey("Blue Dart Air"), { shipped: 4, delivered: 2, rto: 2, avgDays: 2 }], // 50% but too few
  ]);
  const c = pickCourier(options, ctx({ rule: 3, stats, maxRtoPct: 20 }));
  assert.equal(c.option?.id, "2");
  assert.match(c.skipped[0].why, /30% of our parcels came back/);
  assert.equal(pickCourier(options, ctx({ rule: 3, stats, maxRtoPct: 0 })).option?.id, "4");
});

test("when everything is filtered out the parcel still ships, but never without COD support", () => {
  const all = pickCourier(options, ctx({ rule: 1, blocked: ["a", "e"].map(courierKey).concat(["delhivery", "blue", "xpress", "ekart"]) }));
  assert.equal(all.option?.id, "3");
  assert.match(all.reason, /used anyway/);
  assert.equal(pickCourier([opt("9", "X", 100, 1, { cod: false })], ctx({ cod: true })).option, null);
  // Rule 0 with no recommendation marked and nothing filtered: the courier company picks.
  assert.equal(pickCourier([opt("5", "A", 100, 1), opt("6", "B", 90, 2)], ctx()).option, null);
  assert.equal(pickCourier([], ctx({ rule: 1 })).option, null);
});

test("test courier: heavier and farther costs more; Economy takes COD only in the south", () => {
  const ship = (pincode: string) => ({ name: "", phone: "", email: null, line1: "", line2: null, city: "", state: "", pincode });
  const near = testCourierOptions({ weightGrams: 400, paymentMethod: "PREPAID", ship: ship("637211") });
  const heavyFar = testCourierOptions({ weightGrams: 1600, paymentMethod: "PREPAID", ship: ship("110001") });
  assert.ok(heavyFar[0].ratePaise > near[0].ratePaise);
  assert.equal(testCourierOptions({ weightGrams: 400, paymentMethod: "COD", ship: ship("110001") }).length, 2);
  assert.equal(testCourierOptions({ weightGrams: 400, paymentMethod: "COD", ship: ship("600001") }).length, 3);
});
