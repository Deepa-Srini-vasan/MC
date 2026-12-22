import { test } from "node:test";
import assert from "node:assert/strict";
import { createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes, verify } from "node:crypto";
import { b64u, cleanPush, deviceLabel, encryptPayload, fromB64u, makeVapidKeys, orderPushText, subscriptionProblem, vapidAuthHeader } from "@/lib/messaging/webPushRules";

const hmac = (k: Buffer, d: Buffer) => createHmac("sha256", k).update(d).digest();

/** The browser's side of RFC 8291, to prove the server's encryption decrypts. */
function decrypt(body: Buffer, ua: ReturnType<typeof createECDH>, auth: Buffer) {
  const salt = body.subarray(0, 16);
  const idlen = body[20];
  const asPublic = body.subarray(21, 21 + idlen);
  const ct = body.subarray(21 + idlen);
  const shared = ua.computeSecret(asPublic);
  const ikm = hmac(hmac(auth, shared), Buffer.concat([Buffer.from("WebPush: info\0"), ua.getPublicKey(), asPublic, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01", "binary")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01", "binary")).subarray(0, 12);
  const d = createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(ct.subarray(ct.length - 16));
  const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  assert.equal(plain[plain.length - 1], 2);
  return plain.subarray(0, -1).toString();
}

test("payload encryption round-trips (RFC 8291)", () => {
  const ua = createECDH("prime256v1");
  ua.generateKeys();
  const auth = randomBytes(16);
  const msg = JSON.stringify({ title: "Order shipped", body: "NFZ-1 is on its way ✓", url: "/order/NFZ-1" });
  const enc = encryptPayload(Buffer.from(msg), b64u(ua.getPublicKey()), b64u(auth));
  assert.equal(enc.readUInt32BE(16), 4096);
  assert.equal(decrypt(enc, ua, auth), msg);
});

test("VAPID header verifies with the public key", () => {
  const keys = makeVapidKeys();
  assert.equal(fromB64u(keys.publicKey).length, 65);
  const h = vapidAuthHeader("https://fcm.googleapis.com/fcm/send/abc", keys, "mailto:support@example.com", 1_700_000_000_000);
  const m = h.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/)!;
  assert.ok(m);
  assert.equal(m[4], keys.publicKey);
  const claims = JSON.parse(fromB64u(m[2]).toString());
  assert.deepEqual(claims, { aud: "https://fcm.googleapis.com", exp: 1_700_000_000 + 43200, sub: "mailto:support@example.com" });
  const pub = fromB64u(keys.publicKey);
  const key = createPublicKey({ key: { kty: "EC", crv: "P-256", x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33)) }, format: "jwk" });
  assert.ok(verify("sha256", Buffer.from(`${m[1]}.${m[2]}`), { key, dsaEncoding: "ieee-p1363" }, fromB64u(m[3])));
});

test("subscriptions are checked", () => {
  const ua = createECDH("prime256v1");
  ua.generateKeys();
  const keys = { p256dh: b64u(ua.getPublicKey()), auth: b64u(randomBytes(16)) };
  assert.equal(subscriptionProblem({ endpoint: "https://fcm.googleapis.com/fcm/send/x", keys }), null);
  assert.equal(subscriptionProblem({ endpoint: "https://web.push.apple.com/abc", keys }), null);
  assert.equal(subscriptionProblem({ endpoint: "https://evil.example.com/x", keys }), "Unknown push service");
  assert.equal(subscriptionProblem({ endpoint: "http://localhost:4000/x", keys }), "Unknown push service");
  assert.equal(subscriptionProblem({ endpoint: "http://localhost:4000/x", keys }, true), null);
  assert.equal(subscriptionProblem({ endpoint: "https://fcm.googleapis.com/x", keys: { ...keys, auth: "abc" } }), "Bad auth secret");
  assert.equal(subscriptionProblem(null), "Missing endpoint");
});

test("admin push, device, order texts", () => {
  assert.deepEqual(cleanPush({ title: " Diwali  offer ", body: "20% off all millets", url: "/c/noodles-pasta" }), { title: "Diwali offer", body: "20% off all millets", url: "/c/noodles-pasta" });
  assert.deepEqual(cleanPush({ title: "Hi there", body: "Hello world" }), { title: "Hi there", body: "Hello world", url: "/" });
  assert.ok("error" in cleanPush({ title: "Hi there", body: "Hello", url: "https://evil.com" }));
  assert.ok("error" in cleanPush({ title: "Hi there", body: "Hello", url: "//evil.com" }));
  assert.ok("error" in cleanPush({ title: "x", body: "Hello" }));
  assert.equal(deviceLabel("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"), "Chrome on Android");
  assert.equal(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) AppleWebKit Version/18.0 Mobile Safari/604.1"), "Safari on iPhone/iPad");
  assert.equal(orderPushText("SHIPPED", "NFZ-1")?.title, "On its way");
  assert.equal(orderPushText("PENDING_PAYMENT", "NFZ-1"), null);
});
