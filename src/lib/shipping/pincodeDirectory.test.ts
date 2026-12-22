/**
 * Pincode directory parsing and pre-fill choice (src/lib/shipping/pincodeDirectoryParse.ts).
 * Run: npx tsx --test src/lib/shipping/pincodeDirectory.test.ts   (no database needed)
 * The rows below are test data in the directory's format, not a copy of it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCsv } from "@/lib/core/csvImport";
import { fillFromPlace, type PincodePlace } from "@/components/address/pincodePlace";
import { directoryColumns, normaliseState, placeFromRows, splitOffice, titleCase, toPincodeRow, type PincodeRow } from "@/lib/shipping/pincodeDirectoryParse";

const CSV = `circlename,regionname,divisionname,officename,pincode,officetype,delivery,district,statename,latitude,longitude
Tamilnadu Circle,Western Region,Salem West Division,Alpha Nagar B.O,637999,BO,Delivery,NAMAKKAL,TAMIL NADU,11.3,77.8
Tamilnadu Circle,Western Region,Salem West Division,Townville S.O,637999,PO,Delivery,NAMAKKAL,TAMIL NADU,11.3,77.8
Tamilnadu Circle,Western Region,Salem West Division,Beta Puram B.O,637999,BO,Non Delivery,NAMAKKAL,TAMIL NADU,NA,NA
Test Circle,Test Region,Test Division,Old Town H.O,605999,HO,Delivery,PONDICHERRY,PONDICHERRY,NA,NA
Test Circle,Test Region,Test Division,Coast G.P.O.,396999,PO,Delivery,DAMAN,THE DADRA AND NAGAR HAVELI AND DAMAN AND DIU,NA,NA
Bad Circle,Bad Region,Bad Division,Nowhere B.O,012345,BO,Delivery,X,TAMIL NADU,NA,NA
Bad Circle,Bad Region,Bad Division,Somewhere B.O,999999,BO,Delivery,X,ATLANTIS,NA,NA`;

function rows(): (PincodeRow | { skip: string })[] {
  const p = parseCsv(CSV);
  const c = directoryColumns(p.header);
  assert.ok("cols" in c);
  return p.rows.map((r) => toPincodeRow(r.cells, c.cols));
}

test("state names become the names used in address forms", () => {
  assert.equal(normaliseState("TAMIL NADU"), "Tamil Nadu");
  assert.equal(normaliseState("JAMMU & KASHMIR"), "Jammu and Kashmir");
  assert.equal(normaliseState("THE DADRA AND NAGAR HAVELI AND DAMAN AND DIU"), "Dadra and Nagar Haveli and Daman and Diu");
  assert.equal(normaliseState("PONDICHERRY"), "Puducherry");
  assert.equal(normaliseState("ORISSA"), "Odisha");
  assert.equal(normaliseState("ATLANTIS"), null);
});

test("office suffixes are removed and the type is read", () => {
  assert.deepEqual(splitOffice("Townville S.O"), { name: "Townville", type: "SO" });
  assert.deepEqual(splitOffice("Alpha Nagar B.O"), { name: "Alpha Nagar", type: "BO" });
  assert.deepEqual(splitOffice("Coast G.P.O."), { name: "Coast", type: "HO" });
  assert.deepEqual(splitOffice("Plain Name"), { name: "Plain Name", type: "PO" });
  assert.equal(titleCase("NAMAKKAL"), "Namakkal");
  assert.equal(titleCase("ANDAMAN AND NICOBAR"), "Andaman and Nicobar");
});

test("rows are parsed; bad pincodes and unknown states are skipped", () => {
  const r = rows();
  const ok = r.filter((x): x is PincodeRow => !("skip" in x));
  assert.equal(ok.length, 5);
  assert.deepEqual(r.filter((x) => "skip" in x).map((x) => (x as { skip: string }).skip), ["bad pincode", 'unknown state "ATLANTIS"']);
  const town = ok.find((x) => x.office === "Townville")!;
  assert.equal(town.officeType, "SO", "the name's S.O wins over a generic PO type");
  assert.equal(town.district, "Namakkal");
  assert.equal(ok.find((x) => x.office === "Beta Puram")!.delivery, false);
});

test("missing columns are reported", () => {
  const c = directoryColumns(["name", "pincode"]);
  assert.ok("missing" in c && c.missing.includes("state"));
});

test("pre-fill: the sub office is the town, delivery areas come first", () => {
  const ok = rows().filter((x): x is PincodeRow => !("skip" in x) && x.pincode === "637999");
  const p = placeFromRows("637999", ok)!;
  assert.equal(p.city, "Townville");
  assert.equal(p.district, "Namakkal");
  assert.equal(p.state, "Tamil Nadu");
  assert.deepEqual(p.areas, ["Alpha Nagar", "Townville", "Beta Puram"]);
  assert.equal(p.source, "directory");
});

test("pre-fill: only branch offices → the district is the city", () => {
  const p = placeFromRows("600999", [{ office: "Village", officeType: "BO", delivery: true, district: "Some District", state: "Tamil Nadu" }])!;
  assert.equal(p.city, "Some District");
  assert.equal(placeFromRows("600999", []), null);
});


test("form fill: replaces a city we filled, never one the person typed, and is safe to run twice", () => {
  const states = ["Tamil Nadu", "Puducherry"];
  const filled = new Set<string>();
  const a: PincodePlace = { pincode: "637999", city: "Townville", district: "Namakkal", state: "Tamil Nadu", areas: [], source: "directory" };
  const b: PincodePlace = { pincode: "605999", city: "Old Town", district: "Pondicherry", state: "Puducherry", areas: [], source: "directory" };
  let cur = { city: "", state: "" };
  cur = fillFromPlace(cur, a, states, filled);
  assert.deepEqual(cur, { city: "Townville", state: "Tamil Nadu" });
  // React may run the updater twice with the same input: both runs must agree.
  const once = fillFromPlace(cur, b, states, filled);
  const twice = fillFromPlace(cur, b, states, filled);
  assert.deepEqual(once, { city: "Old Town", state: "Puducherry" });
  assert.deepEqual(twice, once);
  const typed = fillFromPlace({ city: "My Village", state: "Puducherry" }, a, states, filled);
  assert.deepEqual(typed, { city: "My Village", state: "Tamil Nadu" });
  assert.deepEqual(fillFromPlace(cur, { ...a, source: "none" }, states, filled), cur);
});
