import { test } from "node:test";
import assert from "node:assert/strict";
import { addressLine, cleanLines, pickAddress, pickMethod, sameTotal } from "@/lib/auth/oneTapRules";

test("address and payment choice", () => {
  assert.equal(pickAddress([]), null);
  assert.equal(pickAddress([{ id: "a", isDefault: false }, { id: "b", isDefault: true }])?.id, "b");
  assert.equal(pickAddress([{ id: "a", isDefault: false }, { id: "b", isDefault: false }])?.id, "a");
  const ok = { pincode: true, order: true };
  assert.equal(pickMethod(null, ok), "ONLINE");
  assert.equal(pickMethod("ONLINE", ok), "ONLINE");
  assert.equal(pickMethod("WALLET", ok), "ONLINE");
  assert.equal(pickMethod("COD", ok), "COD");
  assert.equal(pickMethod("COD", { ...ok, pincode: false }), "ONLINE");
  assert.equal(pickMethod("COD", { ...ok, order: false }), "ONLINE");
  assert.equal(pickMethod("COD", { ...ok, advanceRequired: true }), "ONLINE");
  assert.equal(pickMethod("COD", { ...ok, blocked: true }), "ONLINE");
});

test("totals, address line and lines", () => {
  assert.equal(sameTotal(12300, 12300), true);
  assert.equal(sameTotal("12300", 12300), false);
  assert.equal(sameTotal(12299, 12300), false);
  assert.equal(sameTotal(undefined, 0), false);
  assert.equal(addressLine({ name: "Priya", line1: "12 Gandhi St", city: "Chennai", pincode: "600001" }), "Priya · 12 Gandhi St, Chennai 600001");
  assert.equal(addressLine({ name: "A", line1: "x".repeat(40), city: "C", pincode: "600001" }, 10), `A · ${"x".repeat(9)}…, C 600001`);
  const v = "cmx30xmc4000a3fevswrj4zyv";
  assert.deepEqual(cleanLines([{ variantId: v, qty: 2 }]), [{ variantId: v, qty: 2 }]);
  assert.equal(cleanLines([]), null);
  assert.equal(cleanLines([{ variantId: v, qty: 0 }]), null);
  assert.equal(cleanLines([{ variantId: v, qty: 1.5 }]), null);
  assert.equal(cleanLines([{ variantId: "x", qty: 1 }]), null);
  assert.equal(cleanLines([{ variantId: v, qty: 1 }, { variantId: v, qty: 1 }]), null);
  assert.equal(cleanLines([{ variantId: v, qty: 1 }, { variantId: v, qty: 1, bundleKey: "k1", bundleId: "b1" }])?.length, 2);
  assert.equal(cleanLines("nope"), null);
});
