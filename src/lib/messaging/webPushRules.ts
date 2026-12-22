/**
 * Web Push (RFC 8030) with VAPID (RFC 8292) and aes128gcm message encryption (RFC 8291), using only
 * Node's crypto. Pure functions, tested in webPush.test.ts; sending and storage are in webPush.ts.
 */
import { createCipheriv, createECDH, createHmac, createPrivateKey, randomBytes, sign } from "node:crypto";

export const b64u = (b: Buffer | Uint8Array) => Buffer.from(b).toString("base64url");
export const fromB64u = (s: string) => Buffer.from(s, "base64url");

/** A new VAPID key pair (raw P-256, base64url): public 65 bytes, private 32 bytes. */
export function makeVapidKeys() {
  const e = createECDH("prime256v1");
  e.generateKeys();
  return { publicKey: b64u(e.getPublicKey()), privateKey: b64u(e.getPrivateKey()) };
}

/** Browsers' push services. Anything else is refused, so a crafted subscription can't make the server call arbitrary addresses. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];

/** Checks a subscription from the browser. allowLocal: development only (local test receiver). */
export function subscriptionProblem(s: unknown, allowLocal = false): string | null {
  const o = s as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  if (!o || typeof o.endpoint !== "string" || o.endpoint.length > 1000) return "Missing endpoint";
  let u: URL;
  try { u = new URL(o.endpoint); } catch { return "Bad endpoint"; }
  const local = allowLocal && u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1");
  if (!local && (u.protocol !== "https:" || !PUSH_HOSTS.some((re) => re.test(u.hostname)))) return "Unknown push service";
  const p = typeof o.keys?.p256dh === "string" ? fromB64u(o.keys.p256dh) : null;
  const a = typeof o.keys?.auth === "string" ? fromB64u(o.keys.auth) : null;
  if (!p || p.length !== 65 || p[0] !== 4) return "Bad key";
  if (!a || a.length !== 16) return "Bad auth secret";
  return null;
}

function privateKeyObject(publicKey: string, privateKey: string) {
  const pub = fromB64u(publicKey);
  return createPrivateKey({ key: { kty: "EC", crv: "P-256", d: privateKey, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) }, format: "jwk" });
}

/** The Authorization header value: "vapid t=<JWT>, k=<public key>". */
export function vapidAuthHeader(endpoint: string, keys: { publicKey: string; privateKey: string }, subject: string, now = Date.now()) {
  const header = b64u(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u(Buffer.from(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })));
  const data = `${header}.${claims}`;
  const sig = sign("sha256", Buffer.from(data), { key: privateKeyObject(keys.publicKey, keys.privateKey), dsaEncoding: "ieee-p1363" });
  return `vapid t=${data}.${b64u(sig)}, k=${keys.publicKey}`;
}

const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();

/** Encrypts a payload for one subscription (aes128gcm, single record). */
export function encryptPayload(payload: Buffer, p256dh: string, auth: string, opts: { salt?: Buffer; serverKeys?: ReturnType<typeof createECDH> } = {}) {
  const uaPublic = fromB64u(p256dh);
  const authSecret = fromB64u(auth);
  const server = opts.serverKeys ?? createECDH("prime256v1");
  if (!opts.serverKeys) server.generateKeys();
  const asPublic = server.getPublicKey();
  const shared = server.computeSecret(uaPublic);
  const salt = opts.salt ?? randomBytes(16);
  const ikm = hmac(hmac(authSecret, shared), Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01", "binary")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01", "binary")).subarray(0, 12);
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

export type PushPayload = { title: string; body: string; url: string; tag?: string };
export const PUSH_LIMITS = { title: 60, body: 180 };

/** Validates an admin push; the link must be a page on this site. */
export function cleanPush(input: { title?: string; body?: string; url?: string }): PushPayload | { error: string } {
  const title = (input.title ?? "").trim().replace(/\s+/g, " ");
  const body = (input.body ?? "").trim().replace(/[ \t]+/g, " ");
  const url = (input.url ?? "").trim() || "/";
  if (title.length < 3 || title.length > PUSH_LIMITS.title) return { error: `Title: 3 to ${PUSH_LIMITS.title} characters` };
  if (body.length < 3 || body.length > PUSH_LIMITS.body) return { error: `Message: 3 to ${PUSH_LIMITS.body} characters` };
  if (!/^\/(?!\/)[\w\-./?=&%#~]*$/.test(url)) return { error: "Link: a page on this site starting with /, like /c/noodles-pasta" };
  return { title, body, url };
}

/** "Chrome on Android" from a user agent (shown in the customer's own device list). */
export function deviceLabel(ua: string | null | undefined) {
  if (!ua) return null;
  const browser = /Edg\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : null;
  return os ? `${browser} on ${os}` : browser;
}

/** Order status → short push text (null: no push for that status). */
export function orderPushText(status: string, number: string): { title: string; body: string } | null {
  const m: Record<string, [string, string]> = {
    CONFIRMED: ["Order confirmed", `Your order ${number} is confirmed. We'll let you know when it ships.`],
    PACKED: ["Order packed", `Your order ${number} is packed and ready to go.`],
    SHIPPED: ["On its way", `Your order ${number} has shipped. Tap to track it.`],
    DELIVERED: ["Delivered", `Your order ${number} was delivered. Enjoy your millets!`],
    CANCELLED: ["Order cancelled", `Your order ${number} was cancelled. Tap for details.`],
    REFUNDED: ["Refund sent", `The refund for order ${number} has been sent.`],
  };
  const r = m[status];
  return r ? { title: r[0], body: r[1] } : null;
}
