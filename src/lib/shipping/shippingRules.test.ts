/**
 * Location-based shipping rules (src/lib/shipping/shippingRuleMatch.ts). Run: npx tsx --test src/lib/shipping/shippingRules.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMatches, pickRule, shippingTerms, type RuleLike } from "@/lib/shipping/shippingRuleMatch";

const rule = (o: Partial<RuleLike> & Pick<RuleLike, "id" | "kind" | "matches">): RuleLike =>
  ({ name: o.id, feePaise: 9900, freeAbovePaise: null, codOff: false, active: true, createdAt: new Date(2026, 0, 1), ...o });

const ne = rule({ id: "ne", kind: "STATE", matches: "Assam\nMeghalaya", feePaise: 14900, freeAbovePaise: 299900, codOff: true });
const p79 = rule({ id: "p79", kind: "PINCODE", matches: "79\n78", feePaise: 12900 });
const one = rule({ id: "one", kind: "PINCODE", matches: "781001", feePaise: 4900 });
const off = rule({ id: "off", kind: "PINCODE", matches: "6", feePaise: 0, active: false });

test("the longest pincode prefix beats a shorter one and a state rule", () => {
  assert.equal(pickRule([ne, p79, one], "781001", "Assam")?.id, "one");
  assert.equal(pickRule([ne, p79, one], "781005", "Assam")?.id, "p79");
  assert.equal(pickRule([ne], "781005", "Assam")?.id, "ne");
  assert.equal(pickRule([ne, p79], "600001", "Tamil Nadu"), null);
});

test("inactive rules and missing state are ignored", () => {
  assert.equal(pickRule([off], "600001", "Tamil Nadu"), null);
  assert.equal(pickRule([ne], "781005", null), null);
  assert.equal(pickRule([ne], "781005", " assam "), ne);
});

test("equal prefixes: the cheaper rule, then the older one", () => {
  const a = rule({ id: "a", kind: "PINCODE", matches: "79", feePaise: 15000 });
  const b = rule({ id: "b", kind: "PINCODE", matches: "79", feePaise: 9000 });
  const c = rule({ id: "c", kind: "PINCODE", matches: "79", feePaise: 9000, createdAt: new Date(2025, 0, 1) });
  assert.equal(pickRule([a, b], "790001")?.id, "b");
  assert.equal(pickRule([a, b, c], "790001")?.id, "c");
});

test("terms fall back to the store's threshold", () => {
  const d = { feePaise: 4900, freeAbovePaise: 99900 };
  assert.deepEqual(shippingTerms(null, d), { feePaise: 4900, freeAbovePaise: 99900, codOff: false, ruleName: null, express: null });
  assert.deepEqual(shippingTerms(p79, d), { feePaise: 12900, freeAbovePaise: 99900, codOff: false, ruleName: "p79", express: null });
  assert.deepEqual(shippingTerms(ne, d), { feePaise: 14900, freeAbovePaise: 299900, codOff: true, ruleName: "ne", express: null });
});

test("parsing what staff type", () => {
  assert.deepEqual(parseMatches("PINCODE", "79, 78\n 682 001 \n79"), { ok: true, entries: ["79", "78", "682001"] });
  assert.equal(parseMatches("PINCODE", "079").ok, false);
  assert.equal(parseMatches("PINCODE", "1234567").ok, false);
  assert.deepEqual(parseMatches("STATE", "assam, MEGHALAYA"), { ok: true, entries: ["Assam", "Meghalaya"] });
  assert.equal(parseMatches("STATE", "Atlantis").ok, false);
  assert.equal(parseMatches("STATE", " ").ok, false);
});

test("express: offered only where a rule sets an express fee", async () => {
  const { shippingTerms } = await import("@/lib/shipping/shippingRuleMatch");
  const base = { id: "r", name: "Chennai", kind: "PINCODE", matches: "600", feePaise: 4900, freeAbovePaise: null, codOff: false, active: true };
  assert.equal(shippingTerms(null, { feePaise: 4900, freeAbovePaise: 49900 }).express, null);
  assert.equal(shippingTerms(base, { feePaise: 4900, freeAbovePaise: 49900 }).express, null);
  assert.deepEqual(shippingTerms({ ...base, expressFeePaise: 9900, expressEtaDays: 1 }, { feePaise: 4900, freeAbovePaise: 49900 }).express, { feePaise: 9900, etaDays: 1 });
});
