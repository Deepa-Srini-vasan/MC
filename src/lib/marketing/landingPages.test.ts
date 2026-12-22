/**
 * Landing page rules (src/lib/marketing/landingPageRules.ts). Run: npx tsx --test src/lib/marketing/landingPages.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { landingPath, metaDescriptionFor, slugProblem, slugify, uniqueSlug } from "@/lib/marketing/landingPageRules";

test("slugify makes a clean web address", () => {
  assert.equal(slugify("Pongal Millet Sale 2027!"), "pongal-millet-sale-2027");
  assert.equal(slugify("  Ragi & Jowar — Café  "), "ragi-and-jowar-cafe");
  assert.equal(slugify("தமிழ்"), "");
  assert.ok(slugify("x".repeat(100)).length <= 60);
});

test("slug problems", () => {
  assert.equal(slugProblem("pongal-sale"), null);
  assert.match(slugProblem("a")!, /at least/);
  assert.match(slugProblem("Pongal Sale")!, /small letters/);
  assert.match(slugProblem("double--dash")!, /single dashes/);
  assert.match(slugProblem("-start")!, /small letters/);
  assert.match(slugProblem("admin")!, /reserved/);
});

test("unique slugs", () => {
  assert.equal(uniqueSlug("diwali", []), "diwali");
  assert.equal(uniqueSlug("diwali", ["diwali", "diwali-2"]), "diwali-3");
  assert.ok(uniqueSlug("y".repeat(60), ["y".repeat(60)]).endsWith("-2"));
  assert.ok(uniqueSlug("y".repeat(60), ["y".repeat(60)]).length <= 60);
});

test("meta description falls back to page text and is trimmed at a word", () => {
  assert.equal(metaDescriptionFor("Typed", "ignored"), "Typed");
  assert.equal(metaDescriptionFor("", "## Fresh **millet** noodles"), "Fresh millet noodles");
  const long = metaDescriptionFor(null, "word ".repeat(60));
  assert.ok(long.length <= 160 && long.endsWith("…") && !long.includes("wor…"));
  assert.equal(landingPath("x"), "/pages/x");
});
