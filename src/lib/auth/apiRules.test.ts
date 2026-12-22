/**
 * Developer API rules (src/lib/auth/apiRules.ts). Run: npx tsx --test src/lib/auth/apiRules.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  KEY_RE, decodeCursor, encodeCursor, hashKey, isApiScope, isPrivateAddress, keyFromHeaders, newApiKey, pageSize, parseList, signPayload, verifySignature, webhookUrlProblem,
} from "@/lib/auth/apiRules";

test("keys: shape, hash and prefix; read from the header", () => {
  const k = newApiKey();
  assert.match(k.key, KEY_RE);
  assert.equal(k.hash, hashKey(k.key));
  assert.equal(k.prefix, k.key.slice(0, 12));
  assert.notEqual(newApiKey().key, k.key);
  assert.equal(keyFromHeaders(new Headers({ authorization: `Bearer ${k.key}` })), k.key);
  assert.equal(keyFromHeaders(new Headers({ "x-api-key": k.key })), k.key);
  assert.equal(keyFromHeaders(new Headers({ authorization: "Bearer nope" })), null);
  assert.equal(keyFromHeaders(new Headers()), null);
});

test("scopes list keeps only known ones, once", () => {
  assert.deepEqual(parseList("orders:read, products:read,orders:read,admin:all", isApiScope), ["orders:read", "products:read"]);
});

test("signatures verify, and fail when changed or too old", () => {
  const now = 1_800_000_000;
  const sig = signPayload("whsec_x", now, '{"a":1}');
  assert.match(sig, /^sha256=[0-9a-f]{64}$/);
  assert.equal(verifySignature("whsec_x", now, '{"a":1}', sig, now + 10), true);
  assert.equal(verifySignature("whsec_x", now, '{"a":2}', sig, now + 10), false);
  assert.equal(verifySignature("whsec_y", now, '{"a":1}', sig, now + 10), false);
  assert.equal(verifySignature("whsec_x", now, '{"a":1}', sig, now + 301), false);
  assert.equal(verifySignature("whsec_x", now, '{"a":1}', "sha256=short", now), false);
});

test("private and reserved addresses are refused", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.121", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "not-an-ip"]) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ["8.8.8.8", "172.32.0.1", "203.0.113.9", "2606:4700::1111"]) assert.equal(isPrivateAddress(ip), false, ip);
});

test("webhook URLs", () => {
  assert.equal(webhookUrlProblem("https://hooks.example.com/orders", true), null);
  assert.match(webhookUrlProblem("http://hooks.example.com/orders", true) ?? "", /https/);
  assert.equal(webhookUrlProblem("http://localhost:4000/x", false), null);
  assert.match(webhookUrlProblem("https://localhost/x", true) ?? "", /private/);
  assert.match(webhookUrlProblem("https://10.0.0.5/x", true) ?? "", /private/);
  assert.match(webhookUrlProblem("https://user:pw@example.com/x", true) ?? "", /password/);
  assert.match(webhookUrlProblem("not a url", true) ?? "", /full web address/);
});

test("cursor round-trips and paging is capped", () => {
  const at = new Date(1_800_000_000_123);
  assert.deepEqual(decodeCursor(encodeCursor(at, "cmabc1234567")), { at, id: "cmabc1234567" });
  assert.equal(decodeCursor("garbage"), null);
  assert.equal(pageSize("500"), 100);
  assert.equal(pageSize(null), 50);
  assert.equal(pageSize("-3"), 50);
});
