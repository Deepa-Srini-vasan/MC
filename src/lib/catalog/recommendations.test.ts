/**
 * Ranking for "Frequently bought together" and cart suggestions (src/lib/catalog/recommendationRank.ts).
 * Run: npx tsx --test src/lib/catalog/recommendations.test.ts   (no database needed)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { coOccurrence, fallbackOrder, rankRecommendations, type RankInput } from "@/lib/catalog/recommendationRank";

const orders = [
  ["ragi", "foxtail", "kodo"],
  ["ragi", "foxtail"],
  ["ragi", "foxtail", "foxtail"], // repeats in one order count once
  ["ragi", "kodo"],
  ["ragi", "little"],
  ["kodo"],
];

test("coOccurrence counts each order once per pair, most first", () => {
  const co = coOccurrence(orders);
  assert.deepEqual(co.ragi, [["foxtail", 3], ["kodo", 2], ["little", 1]]);
  assert.deepEqual(co.foxtail, [["ragi", 3], ["kodo", 1]]);
  assert.equal(co.kodo.length, 2);
  assert.equal(coOccurrence(orders, 1).ragi.length, 1);
});

const base = (over: Partial<RankInput> = {}): RankInput => ({
  base: ["ragi"],
  co: coOccurrence(orders),
  picks: {},
  picksOnly: new Set(),
  fallback: [],
  limit: 3,
  ...over,
});

test("co-purchases first (below the minimum left out), then picks, then fallback", () => {
  const r = rankRecommendations(base({ picks: { ragi: ["barnyard", "foxtail"] }, fallback: ["ragi", "proso", "little"] }));
  assert.deepEqual(r.map((x) => [x.id, x.source, x.n]), [["foxtail", "co", 3], ["kodo", "co", 2], ["barnyard", "pick", 0]]);
  const more = rankRecommendations(base({ picks: { ragi: ["barnyard"] }, fallback: ["ragi", "proso", "little"], limit: 10 }));
  assert.deepEqual(more.map((x) => x.id), ["foxtail", "kodo", "barnyard", "proso", "little"]);
});

test("never recommends the product itself, excluded or ineligible products", () => {
  const r = rankRecommendations(base({ fallback: ["ragi", "proso", "samai"], exclude: ["foxtail"], eligible: new Set(["kodo", "samai", "foxtail", "ragi"]) }));
  assert.deepEqual(r.map((x) => x.id), ["kodo", "samai"]);
});

test("'use only my picks' skips computed suggestions for that product", () => {
  const r = rankRecommendations(base({ picksOnly: new Set(["ragi"]), picks: { ragi: ["barnyard"] }, fallback: ["proso"] }));
  assert.deepEqual(r.map((x) => [x.id, x.source]), [["barnyard", "pick"]]);
  assert.deepEqual(rankRecommendations(base({ picksOnly: new Set(["ragi"]), fallback: ["proso"] })), []);
});

test("cart: sums co-purchases over the cart, round-robins picks, honours a mixed picks-only cart", () => {
  const co = { a: [["x", 2], ["y", 2]] as [string, number][], b: [["y", 3], ["z", 2]] as [string, number][] };
  const r = rankRecommendations({ base: ["a", "b"], co, picks: { a: ["p1", "p2"], b: ["q1"] }, picksOnly: new Set(), fallback: ["f"], limit: 10 });
  assert.deepEqual(r.map((x) => x.id), ["y", "x", "z", "p1", "q1", "p2", "f"]);
  assert.equal(r[0].n, 5);
  const mixed = rankRecommendations({ base: ["a", "b"], co, picks: { a: ["p1"] }, picksOnly: new Set(["a"]), fallback: ["f"], limit: 10 });
  assert.deepEqual(mixed.map((x) => x.id), ["y", "z", "p1", "f"]);
});

test("fallbackOrder: same category first, then best-seller flag, then sales", () => {
  const products = { a: { c: "noodles", b: false }, b: { c: "noodles", b: true }, c: { c: "snacks", b: true }, d: { c: "noodles", b: false } };
  assert.deepEqual(fallbackOrder(products, { a: 5, d: 9, c: 50 }, new Set(["noodles"])), ["b", "d", "a", "c"]);
  assert.deepEqual(fallbackOrder(products, {}, new Set(["snacks"]), 2), ["c", "b"]);
});
