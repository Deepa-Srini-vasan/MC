import { test } from "node:test";
import assert from "node:assert/strict";
import { balanceRiders } from "@/lib/shipping/riderBalance";

const o = (id: string, pincode: string) => ({ id, pincode });

test("keeps a pincode together and evens out the totals", () => {
  const orders = [o("a", "600001"), o("b", "600001"), o("c", "600001"), o("d", "600002"), o("e", "600002"), o("f", "600003")];
  const m = balanceRiders(orders, [{ id: "r1" }, { id: "r2" }]);
  assert.equal(m.size, 6);
  assert.equal(m.get("a"), m.get("b"));
  assert.equal(m.get("b"), m.get("c"));
  assert.equal(m.get("d"), m.get("e"));
  const count = (r: string) => [...m.values()].filter((x) => x === r).length;
  assert.deepEqual([count("r1"), count("r2")].sort(), [3, 3]);
});

test("counts deliveries riders already have", () => {
  const m = balanceRiders([o("a", "600001"), o("b", "600002")], [{ id: "r1" }, { id: "r2" }], new Map([["r1", 5]]));
  assert.equal(m.get("a"), "r2");
  assert.equal(m.get("b"), "r2");
});

test("no riders or no orders gives nothing", () => {
  assert.equal(balanceRiders([o("a", "600001")], []).size, 0);
  assert.equal(balanceRiders([], [{ id: "r1" }]).size, 0);
});

test("one rider takes everything", () => {
  const m = balanceRiders([o("a", "1"), o("b", "2")], [{ id: "r1" }]);
  assert.deepEqual([...m.values()], ["r1", "r1"]);
});
