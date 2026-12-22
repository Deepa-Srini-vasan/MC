import { test } from "node:test";
import assert from "node:assert/strict";
import { purchaseEvent, hashPhone, hashEmail, parseAdMatch, sha256 } from "@/lib/marketing/metaCapiRules";

const order = {
  number: "NFZ-100050", userId: "u1", totalPaise: 34800, createdAt: new Date("2026-12-14T10:00:00Z"), shipPhone: "9123450099",
  shipPincode: "638001", shipCity: "Erode", shipState: "Tamil Nadu",
  items: [{ variantId: "v1", qty: 2, unitPaise: 14900 }, { variantId: "gift", qty: 1, unitPaise: 0, isFreeGift: true }],
};

test("meta capi: purchase event matches the pixel and hashes personal data", () => {
  const e = purchaseEvent(order, " Ana@Example.com ", { fbp: "fb.1.1.2", ip: "1.2.3.4", ua: "UA" }, "https://shop.example/", new Date("2026-12-14T10:05:00Z"));
  assert.equal(e.event_id, "NFZ-100050");
  assert.equal(e.custom_data.value, 348);
  assert.deepEqual(e.custom_data.content_ids, ["v1"]);
  assert.equal(e.event_source_url, "https://shop.example/order/NFZ-100050");
  assert.deepEqual(e.user_data.ph, [sha256("919123450099")]);
  assert.deepEqual(e.user_data.em, [sha256("ana@example.com")]);
  assert.equal(e.user_data.st && (e.user_data.st as string[])[0], sha256("tamilnadu"));
  assert.ok(!JSON.stringify(e).includes("9123450099"));
  assert.equal(e.user_data.fbp, "fb.1.1.2");
});

test("meta capi: helpers", () => {
  assert.equal(hashPhone("12"), null);
  assert.equal(hashEmail("nope"), null);
  assert.equal(parseAdMatch("{bad"), null);
  assert.deepEqual(parseAdMatch(JSON.stringify({ fbp: "x", ip: 5 })), { fbp: "x", fbc: undefined, ip: undefined, ua: undefined });
});
