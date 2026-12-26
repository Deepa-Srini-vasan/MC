import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_OPTIONS, FIELD_KEYS, LIST_PRESETS, SHEET_PRESETS, cleanOptions, columnTotals, fieldGroups, pageSize, presetOf, type PrintOrder } from "./orderPrint";
import { currentSort, nextSort, ordersOrderBy, parseFilters, SORT_COLUMNS, type SortColumn } from "../../app/admin/(panel)/orders/filters";

const order = (values: Record<string, string>, paise: Record<string, number> = {}): PrintOrder => ({ id: "x", number: "NFZ-1", gift: false, priority: 0, express: false, values, paise, items: [], amounts: [], history: [] });

test("saved print choices: unknown names are dropped, the rest use the defaults", () => {
  assert.deepEqual(cleanOptions(null), DEFAULT_OPTIONS);
  const o = cleanOptions({ mode: "list", paper: "toString", text: "large", columns: ["total", "nope", "number"], fields: [], newPage: "yes" });
  assert.equal(o.mode, "list");
  assert.equal(o.paper, "A4");
  assert.equal(o.text, "large");
  assert.deepEqual(o.columns, ["number", "total"]);
  assert.deepEqual(o.fields, []);
  assert.equal(o.newPage, true);
});

test("ready-made choices are recognised, and Everything really has every field", () => {
  assert.equal(presetOf(DEFAULT_OPTIONS), "all");
  assert.deepEqual(SHEET_PRESETS.all.fields, FIELD_KEYS);
  for (const [k, { columns }] of Object.entries(LIST_PRESETS)) assert.equal(presetOf(cleanOptions({ mode: "list", columns })), k);
  assert.equal(presetOf({ ...DEFAULT_OPTIONS, fields: ["number"] }), null);
});

test("empty fields print only when asked for", () => {
  const o = order({ number: "NFZ-1", awb: "" });
  assert.deepEqual(fieldGroups(o, { fields: ["number", "awb"], showEmpty: false }).map((g) => g.group), ["Order"]);
  assert.equal(fieldGroups(o, { fields: ["number", "awb"], showEmpty: true })[1].rows[0].value, "–");
});

test("table totals add only amounts; a receipt roll never turns sideways", () => {
  const rows = [order({}, { total: 10050, gst: 500 }), order({}, { total: 20000 })];
  assert.deepEqual(columnTotals(rows, ["number", "total", "gst"]), { total: 30050, gst: 500 });
  assert.equal(pageSize({ paper: "A4", landscape: true }).width, 297);
  assert.equal(pageSize({ paper: "roll", landscape: true }).width, 80);
});

test("every orders column sorts both ways from its heading", () => {
  for (const c of Object.keys(SORT_COLUMNS) as SortColumn[]) {
    const seen = new Set<string>();
    let f = parseFilters({ sort: "priority" });
    for (let i = 0; i < 2; i++) {
      f = parseFilters({ sort: nextSort(f, c) });
      const s = currentSort(f)!;
      assert.equal(s.column, c);
      seen.add(s.dir);
      assert.ok(ordersOrderBy(f).length >= 2);
    }
    assert.equal(seen.size, 2, c);
  }
});

test("an unknown sort falls back to newest first", () => {
  for (const sort of ["bogus", "constructor", "total", "date_desc"]) assert.deepEqual(ordersOrderBy(parseFilters({ sort })), [{ createdAt: "desc" }, { id: "asc" }]);
});
