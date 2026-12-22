/**
 * Custom product attribute rules (src/lib/catalog/attributeRules.ts).
 * Run: npx tsx --test src/lib/catalog/attributes.test.ts   (no database needed)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { appliesTo, attrFiltersFrom, buildOptions, displayValue, normaliseValue, slugCode, uniqueCode, type AttrDef } from "@/lib/catalog/attributeRules";

const def = (over: Partial<AttrDef>): AttrDef => ({ id: "a1", key: "k", type: "TEXT", name: "Thing", options: "[]", showOnProduct: true, filterable: false, categoryIds: "", sort: 0, ...over });
const spice = def({ type: "CHOICE", name: "Spice level", options: JSON.stringify([{ code: "mild", en: "Mild", ta: "காரம் குறைவு" }, { code: "hot", en: "Hot" }]) });
const goodFor = def({ type: "MULTI", name: "Good for", options: JSON.stringify([{ code: "breakfast", en: "Breakfast" }, { code: "kids", en: "Kids' tiffin", hi: "बच्चों का टिफ़िन" }, { code: "snacks", en: "Snacks" }]) });
const yn = { yes: "Yes", no: "No" };

test("keys and codes are URL-safe and unique", () => {
  assert.equal(slugCode("Kids' Tiffin & Snacks!", "x"), "kids-tiffin-snacks");
  assert.equal(slugCode("காரம்", "option-1"), "option-1");
  assert.equal(uniqueCode("mild", ["mild", "mild-2"]), "mild-3");
});

test("choices keep their codes when renamed; new ones get codes; duplicates are refused", () => {
  const r = buildOptions([{ code: "mild", en: "Very mild" }, { en: "Medium" }, { en: " " }, { en: "Hot", ta: "காரம்" }]);
  assert.ok(r.ok);
  assert.deepEqual(r.options, [{ code: "mild", en: "Very mild" }, { code: "medium", en: "Medium" }, { code: "hot", en: "Hot", ta: "காரம்" }]);
  assert.equal(buildOptions([{ en: "Hot" }, { en: "hot" }]).ok, false);
});

test("values are checked per kind", () => {
  assert.deepEqual(normaliseValue(def({ type: "NUMBER" }), "1,200.456"), { ok: true, value: "1200.46" });
  assert.equal(normaliseValue(def({ type: "NUMBER" }), "-3").ok, false);
  assert.deepEqual(normaliseValue(def({ type: "NUMBER" }), ""), { ok: true, value: null });
  assert.deepEqual(normaliseValue(def({ type: "YES_NO" }), "yes"), { ok: true, value: "yes" });
  assert.equal(normaliseValue(spice, "medium").ok, false);
  assert.deepEqual(normaliseValue(goodFor, ["snacks", "breakfast", "snacks"]), { ok: true, value: "breakfast,snacks" });
  assert.deepEqual(normaliseValue(goodFor, []), { ok: true, value: null });
  assert.deepEqual(normaliseValue(def({}), "  Kolli   Hills "), { ok: true, value: "Kolli Hills" });
});

test("shoppers see values in their language, falling back to English", () => {
  assert.equal(displayValue(spice, { value: "mild" }, "ta", yn), "காரம் குறைவு");
  assert.equal(displayValue(spice, { value: "hot" }, "ta", yn), "Hot");
  assert.equal(displayValue(goodFor, { value: "breakfast,kids" }, "hi", yn), "Breakfast, बच्चों का टिफ़िन");
  assert.equal(displayValue(def({ type: "NUMBER", unit: "minutes", unitTa: "நிமிடங்கள்" }), { value: "1500" }, "ta", yn), "1,500 நிமிடங்கள்");
  assert.equal(displayValue(def({ type: "YES_NO" }), { value: "no" }, "en", yn), "No");
  assert.equal(displayValue(def({}), { value: "Kolli Hills", valueHi: "कोल्ली हिल्स" }, "hi", yn), "कोल्ली हिल्स");
  // A choice deleted after it was saved shows nothing rather than a code.
  assert.equal(displayValue(spice, { value: "gone" }, "en", yn), null);
});

test("category scope and filter params", () => {
  assert.equal(appliesTo({ categoryIds: "" }, "c1"), true);
  assert.equal(appliesTo({ categoryIds: "c1,c2" }, "c2"), true);
  assert.equal(appliesTo({ categoryIds: "c1" }, "c3"), false);
  assert.deepEqual(attrFiltersFrom({ f_spice: "mild", f_bad: "x y", millet: "ragi", "f_A B": "z" }), { spice: "mild" });
});
