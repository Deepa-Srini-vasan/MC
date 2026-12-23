import test from "node:test";
import assert from "node:assert/strict";
import { canLoadSampleData, checkPassword, firstAdminProblem } from "./passwordRules";

test("a real store's admin can't use the public sample number or an easy password", () => {
  assert.match(firstAdminProblem("9000000001", "river-lamp-42-stone")!, /sample number/);
  assert.match(firstAdminProblem("9876543210", "admin12345")!, /easy to guess/);
  assert.match(firstAdminProblem("12345", "river-lamp-42-stone")!, /10-digit/);
  assert.equal(firstAdminProblem("9876543210", "river-lamp-42-stone"), null);
});

test("staff passwords need length, letters and a number", () => {
  assert.match(checkPassword("short1")!, /at least 10/);
  assert.match(checkPassword("onlyletters")!, /number/);
  assert.equal(checkPassword("river-lamp-42"), null);
});

test("sample data only loads into a local SQLite file", () => {
  assert.equal(canLoadSampleData("file:./dev.db"), true);
  assert.equal(canLoadSampleData("mysql://u:p@localhost:3306/store"), false);
  assert.equal(canLoadSampleData("postgresql://u:p@db/store"), false);
  assert.equal(canLoadSampleData(undefined), false);
});
