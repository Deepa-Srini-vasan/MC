import { test } from "node:test";
import assert from "node:assert/strict";
import { daysLeft, isShortDated, preferFullShelfLife, shortDatedBatches, shortShelfLifeMessage } from "@/lib/catalog/shelfLifeRules";

const now = new Date("2026-12-14T00:00:00Z");
const inDays = (d: number) => new Date(+now + d * 86400000);

test("days left and short-dated", () => {
  assert.equal(daysLeft(inDays(200), now), 200);
  assert.equal(isShortDated(inDays(179), now, 180), true);
  assert.equal(isShortDated(inDays(180), now, 180), false);
  assert.equal(isShortDated(inDays(1), now, 0), false);
});

test("batches with enough life go first, keeping their order", () => {
  const b = [{ id: "a", expiryDate: inDays(30) }, { id: "b", expiryDate: inDays(200) }, { id: "c", expiryDate: inDays(90) }, { id: "d", expiryDate: inDays(400) }];
  assert.deepEqual(preferFullShelfLife(b, now, 180).map((x) => x.id), ["b", "d", "a", "c"]);
  assert.deepEqual(preferFullShelfLife(b, now, 0).map((x) => x.id), ["a", "b", "c", "d"]);
});

test("short-dated allocations, worst first, and the message", () => {
  const short = shortDatedBatches([
    { batchNo: "B1", sku: "RAGI-200", expiryDate: inDays(120) },
    { batchNo: "B2", sku: "MUESLI-500", expiryDate: inDays(250) },
    { batchNo: "B3", sku: "NOODLE-1", expiryDate: inDays(40) },
  ], now, 180);
  assert.deepEqual(short.map((s) => s.batchNo), ["B3", "B1"]);
  const msg = shortShelfLifeMessage("NFZ-1", short, 180);
  assert.match(msg, /NOODLE-1 batch B3 \(40 days left\)/);
  assert.match(msg, /180-day minimum/);
});
