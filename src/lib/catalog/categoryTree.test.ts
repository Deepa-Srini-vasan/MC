/**
 * Category tree rules (src/lib/catalog/categoryTree.ts). Run: npx tsx --test src/lib/catalog/categoryTree.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { expandIds, parentProblem, trail, treeOrder } from "@/lib/catalog/categoryTree";

const C = [
  { id: "noodles", parentId: "foods", sortOrder: 2, name: "Noodles" },
  { id: "foods", parentId: null, sortOrder: 1, name: "Millet foods" },
  { id: "snacks", parentId: null, sortOrder: 2, name: "Snacks" },
  { id: "pasta", parentId: "foods", sortOrder: 1, name: "Pasta" },
  { id: "orphan", parentId: "gone", sortOrder: 3, name: "Orphan" },
];

test("tree order: mains in order, subs under them", () => {
  assert.deepEqual(treeOrder(C).map((c) => `${c.depth}:${c.id}`), ["0:foods", "1:pasta", "1:noodles", "0:snacks", "0:orphan"]);
});

test("expand includes sub-categories once", () => {
  assert.deepEqual(expandIds(["foods"], C).sort(), ["foods", "noodles", "pasta"]);
  assert.deepEqual(expandIds(["foods", "pasta"], C).sort(), ["foods", "noodles", "pasta"]);
  assert.deepEqual(expandIds(["noodles"], C), ["noodles"]);
  assert.deepEqual(expandIds([], C), []);
});

test("breadcrumb trail", () => {
  assert.deepEqual(trail("noodles", C).map((c) => c.id), ["foods", "noodles"]);
  assert.deepEqual(trail("snacks", C).map((c) => c.id), ["snacks"]);
  assert.deepEqual(trail("nope", C), []);
});

test("only one level deep, never inside itself", () => {
  assert.equal(parentProblem(null, null, C), null);
  assert.equal(parentProblem("snacks", "foods", C), null);
  assert.equal(parentProblem(null, "foods", C), null);
  assert.match(parentProblem("foods", "foods", C)!, /inside itself/);
  assert.match(parentProblem("snacks", "noodles", C)!, /already a sub-category/);
  assert.match(parentProblem("foods", "snacks", C)!, /own sub-categories/);
  assert.match(parentProblem("snacks", "gone", C)!, /no longer exists/);
});
