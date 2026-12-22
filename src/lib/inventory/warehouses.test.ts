import { test } from "node:test";
import assert from "node:assert/strict";
import { codeProblem, nextTransferSeq, parseStates, pickingOrder, receivedQty, shipsFromLabel, transferProblems, warehouseRank } from "@/lib/inventory/warehouseRules";

test("states and codes", () => {
  assert.deepEqual(parseStates(" Tamil Nadu, kerala ,Tamil  Nadu,,\nKarnataka"), ["Tamil Nadu", "kerala", "Karnataka"]);
  assert.deepEqual(parseStates(null), []);
  assert.equal(codeProblem("CHN"), null);
  assert.ok(codeProblem("c"));
  assert.ok(codeProblem("TOO-LONG1"));
});

test("warehouse rank prefers the delivery state, then order, inactive last", () => {
  const ws = [
    { id: "main", code: "MAIN", states: null, sortOrder: 0, isActive: true },
    { id: "chn", code: "CHN", states: "Tamil Nadu, Puducherry", sortOrder: 5, isActive: true },
    { id: "old", code: "OLD", states: "Tamil Nadu", sortOrder: 0, isActive: false },
    { id: "blr", code: "BLR", states: "Karnataka", sortOrder: 1, isActive: true },
  ];
  assert.deepEqual([...warehouseRank(ws, "tamil nadu").keys()], ["chn", "main", "blr", "old"]);
  assert.deepEqual([...warehouseRank(ws, "Kerala").keys()], ["main", "blr", "chn", "old"]);
  assert.deepEqual([...warehouseRank(ws, null).keys()], ["main", "blr", "chn", "old"]);
});

test("picking order: warehouse rank, then earliest expiry", () => {
  const d = (s: string) => new Date(s);
  const batches = [
    { id: "a", warehouseId: "main", expiryDate: d("2027-01-01") },
    { id: "b", warehouseId: "chn", expiryDate: d("2027-06-01") },
    { id: "c", warehouseId: "chn", expiryDate: d("2027-03-01") },
    { id: "x", warehouseId: "gone", expiryDate: d("2026-12-31") },
  ];
  const rank = new Map([["chn", 0], ["main", 1]]);
  assert.deepEqual(pickingOrder(batches, rank).map((b) => b.id), ["c", "b", "a", "x"]);
  assert.deepEqual(pickingOrder(batches).map((b) => b.id), ["x", "a", "c", "b"]);
  assert.equal(shipsFromLabel([{ code: "MAIN", qty: 1 }, { code: "CHN", qty: 3 }, { code: "CHN", qty: 1 }]), "CHN 4 · MAIN 1");
});

test("transfer checks", () => {
  const now = new Date("2026-12-01");
  const b = (id: string, extra: Partial<{ warehouseId: string; qtyOnHand: number; recalledAt: Date | null; expiryDate: Date }> = {}) =>
    ({ id, batchNo: id.toUpperCase(), warehouseId: "main", qtyOnHand: 10, recalledAt: null, expiryDate: new Date("2027-06-01"), ...extra });
  const batches = [b("a"), b("r", { recalledAt: now }), b("e", { expiryDate: new Date("2026-11-01") }), b("o", { warehouseId: "chn" })];
  assert.deepEqual(transferProblems("main", "chn", [{ batchId: "a", qty: 10 }], batches, now), []);
  assert.deepEqual(transferProblems("main", "main", [{ batchId: "a", qty: 1 }], batches, now), ["Choose two different warehouses"]);
  assert.deepEqual(transferProblems("main", "chn", [], batches, now), ["Add at least one batch to move"]);
  const bad = transferProblems("main", "chn", [{ batchId: "a", qty: 11 }, { batchId: "a", qty: 1 }, { batchId: "r", qty: 1 }, { batchId: "e", qty: 1 }, { batchId: "o", qty: 1 }, { batchId: "zz", qty: 1 }], batches, now);
  assert.deepEqual(bad, [
    "Batch A has only 10 on hand", "Batch A is listed twice", "Batch R is recalled and can't be moved", "Batch E has expired",
    "Batch O is not in the sending warehouse", "A batch on this transfer no longer exists",
  ]);
  assert.equal(receivedQty("", 5), 5);
  assert.equal(receivedQty("3", 5), 3);
  assert.equal(receivedQty("0", 5), 0);
  assert.equal(receivedQty("6", 5), null);
  assert.equal(receivedQty("1.5", 5), null);
  assert.equal(nextTransferSeq(null), 1001);
  assert.equal(nextTransferSeq("TR-1009"), 1010);
});
