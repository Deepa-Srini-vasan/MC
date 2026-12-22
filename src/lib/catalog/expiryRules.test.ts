import { test } from "node:test";
import assert from "node:assert/strict";
import { clearanceEnds, daysLeft, expiryBucket, suggestedClearancePct } from "@/lib/catalog/expiryRules";

test("expiry: buckets, suggested discount and offer end", () => {
  const now = new Date("2026-12-15T00:00:00Z");
  assert.equal(daysLeft(new Date("2027-01-14T00:00:00Z"), now), 30);
  assert.equal(expiryBucket(-1), "EXPIRED");
  assert.equal(expiryBucket(30), "D30");
  assert.equal(expiryBucket(45), "D60");
  assert.equal(expiryBucket(200), "LATER");
  assert.equal(suggestedClearancePct(10), 40);
  assert.equal(suggestedClearancePct(25), 30);
  assert.equal(suggestedClearancePct(-2), 0);
  assert.equal(clearanceEnds(new Date("2027-01-14T00:00:00Z"), 0, now)?.toISOString().slice(0, 10), "2027-01-11");
  assert.equal(clearanceEnds(new Date("2027-01-14T00:00:00Z"), 20, now)?.toISOString().slice(0, 10), "2026-12-25");
  assert.equal(clearanceEnds(new Date("2026-12-16T00:00:00Z"), 0, now), null);
});
