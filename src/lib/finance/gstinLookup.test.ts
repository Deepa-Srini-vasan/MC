import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { lookupGstin, nameMatches, normaliseBusinessName, parseGstinReply, resetGstinToken } from "@/lib/finance/gstinLookup";

const G = "33AAAFS1234K1ZI";
const found = { results: { message: { Gstin: G, TradeName: "Sri Murugan Traders", LegalName: "SRI MURUGAN TRADING COMPANY PRIVATE LIMITED", StateCode: 33, AddrPncd: 638001, Status: "ACT" }, errorMessage: "", InfoDtls: "", status: "Success", code: 200 } };
const missing = { results: { message: "", errorMessage: "3001: Requested data is not available", InfoDtls: "", status: "Failed", code: 204 } };

const KEYS = { MASTERSINDIA_USERNAME: "u", MASTERSINDIA_PASSWORD: "p", MASTERSINDIA_CLIENT_ID: "c", MASTERSINDIA_CLIENT_SECRET: "s", MASTERSINDIA_USER_GSTIN: "33aaacm1234a1z5" };
const saved: Record<string, string | undefined> = {};
beforeEach(() => { resetGstinToken(); for (const k of Object.keys(KEYS)) saved[k] = process.env[k]; });
afterEach(() => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
const setKeys = () => Object.assign(process.env, KEYS);

test("parse: active GSTIN with legal and trade name", () => {
  const r = parseGstinReply(found, G);
  assert.equal(r.result, "found");
  if (r.result !== "found") return;
  assert.equal(r.details.legalName, "SRI MURUGAN TRADING COMPANY PRIVATE LIMITED");
  assert.equal(r.details.tradeName, "Sri Murugan Traders");
  assert.equal(r.details.active, true);
  assert.equal(r.details.stateCode, "33");
  assert.equal(r.details.pincode, "638001");
});

test("parse: cancelled GSTIN is found but not active; one-digit state code is padded", () => {
  const r = parseGstinReply({ results: { ...found.results, message: { ...found.results.message, Status: "CNL", StateCode: 9 } } }, G);
  assert.ok(r.result === "found" && !r.details.active && r.details.status === "CNL" && r.details.stateCode === "09");
});

test("parse: 'requested data is not available' = not found; other failures = error; junk = error", () => {
  assert.equal(parseGstinReply(missing, G).result, "not-found");
  assert.equal(parseGstinReply({ results: { message: "", errorMessage: "Server busy", status: "Failed", code: 500 } }, G).result, "error");
  assert.equal(parseGstinReply({ hello: 1 }, G).result, "error");
  assert.equal(parseGstinReply({ results: { message: { LegalName: "" }, status: "Success", code: 200 } }, G).result, "not-found");
});

test("lookup is off without keys and never calls out", async () => {
  for (const k of Object.keys(KEYS)) delete process.env[k];
  let calls = 0;
  const r = await lookupGstin(G, (async () => { calls++; return new Response("{}"); }) as typeof fetch);
  assert.deepEqual(r, { result: "off" });
  assert.equal(calls, 0);
});

test("lookup signs in once, reuses the token, sends user_gstin and gstin", async () => {
  setKeys();
  const urls: string[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = String(input);
    urls.push(u);
    if (init?.method === "POST") {
      assert.equal(JSON.parse(String(init.body)).grant_type, "password");
      return new Response(JSON.stringify({ access_token: "tok1", expires_in: 3600 }));
    }
    return new Response(JSON.stringify(found));
  }) as typeof fetch;
  assert.equal((await lookupGstin(G.toLowerCase(), f)).result, "found");
  assert.equal((await lookupGstin(G, f)).result, "found");
  assert.equal(urls.filter((u) => u.includes("oauth")).length, 1);
  const q = new URL(urls[1]).searchParams;
  assert.equal(q.get("access_token"), "tok1");
  assert.equal(q.get("user_gstin"), "33AAACM1234A1Z5");
  assert.equal(q.get("gstin"), G);
});

test("lookup: bad keys or network failure is an error, not a crash", async () => {
  setKeys();
  const bad = (async () => new Response(JSON.stringify({ error: "invalid_client", error_description: "The client credentials are invalid" }), { status: 401 })) as typeof fetch;
  const r = await lookupGstin(G, bad);
  assert.ok(r.result === "error" && /credentials are invalid/.test(r.message));
  const down = (async () => { throw new Error("ECONNREFUSED"); }) as typeof fetch;
  assert.equal((await lookupGstin(G, down)).result, "error");
});

test("names: M/s, Pvt Ltd and punctuation don't matter; trade name counts; different names don't match", () => {
  assert.equal(normaliseBusinessName("M/s. Sri Murugan Traders Pvt. Ltd."), "SRI MURUGAN TRADERS");
  const d = { legalName: "SRI MURUGAN TRADING COMPANY PRIVATE LIMITED", tradeName: "Sri Murugan Traders" };
  assert.equal(nameMatches("M/s Sri Murugan Traders", d), true);
  assert.equal(nameMatches("Sri Murugan Trading Co.", d), true);
  assert.equal(nameMatches("Lakshmi Stores", d), false);
  assert.equal(nameMatches("", d), false);
});
