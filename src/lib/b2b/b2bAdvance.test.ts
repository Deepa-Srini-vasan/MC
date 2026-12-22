import { test } from "node:test";
import assert from "node:assert/strict";
import { advanceFor } from "@/lib/b2b/b2bAdvance";

test("advance: % of the total, rounded up to a rupee, off at 0", () => {
  assert.equal(advanceFor(1478440, 30), 443600);
  assert.equal(advanceFor(100000, 50), 50000);
  assert.equal(advanceFor(100000, 0), 0);
  assert.equal(advanceFor(100000, 100), 0);
});
