import { test } from "node:test";
import assert from "node:assert/strict";
import { shownNutrition, nutritionMissing } from "@/lib/catalog/nutrition";

test("nutrition: placeholders are hidden, real values kept", () => {
  const seed = JSON.stringify([{ label: "Energy", value: "— kcal" }, { label: "Protein", value: "— g" }]);
  assert.deepEqual(shownNutrition(seed), []);
  assert.equal(nutritionMissing(seed), true);
  const mixed = JSON.stringify([{ label: "Energy", value: "362 kcal" }, { label: "Protein", value: "— g" }, { label: "", value: "5 g" }]);
  assert.deepEqual(shownNutrition(mixed), [{ label: "Energy", value: "362 kcal" }]);
  assert.equal(nutritionMissing(mixed), false);
  assert.deepEqual(shownNutrition("{bad"), []);
});
