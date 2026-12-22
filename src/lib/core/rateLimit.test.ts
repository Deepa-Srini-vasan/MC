import { test } from "node:test";
import assert from "node:assert/strict";
import { clientIp } from "@/lib/core/rateLimit";

const h = (xff?: string, real?: string) => new Headers({ ...(xff ? { "x-forwarded-for": xff } : {}), ...(real ? { "x-real-ip": real } : {}) });

test("one proxy: the last entry is the visitor, a faked first entry is ignored", () => {
  assert.equal(clientIp(h("1.1.1.1, 203.0.113.7"), 1), "203.0.113.7");
  assert.equal(clientIp(h("203.0.113.7"), 1), "203.0.113.7");
});

test("two proxies (CDN + load balancer): second from the end", () => {
  assert.equal(clientIp(h("9.9.9.9, 203.0.113.7, 104.16.0.1"), 2), "203.0.113.7");
});

test("fewer entries than proxies falls back to the outermost entry", () => {
  assert.equal(clientIp(h("203.0.113.7"), 2), "203.0.113.7");
});

test("no forwarded header: X-Real-IP, else one shared 'local' bucket", () => {
  assert.equal(clientIp(h(undefined, "198.51.100.4")), "198.51.100.4");
  assert.equal(clientIp(h()), "local");
});
