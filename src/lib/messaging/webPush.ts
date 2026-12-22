import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { siteUrl } from "@/lib/core/site";
import { encryptPayload, makeVapidKeys, orderPushText, vapidAuthHeader, type PushPayload } from "@/lib/messaging/webPushRules";

/**
 * Browser push notifications. Keys: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY (make them with
 * `npx tsx scripts/setup/make-vapid-keys.ts`) and VAPID_SUBJECT (mailto: or https: contact for push services).
 * In development without keys, a key pair is made once and kept in the Setting "push.vapid.dev".
 * Without keys in production push is switched off (the opt-in button doesn't show).
 */
const isProd = () => process.env.NODE_ENV === "production";
let devKeys: { publicKey: string; privateKey: string } | null = null;

export async function vapidKeys(): Promise<{ publicKey: string; privateKey: string } | null> {
  const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (pub && priv) return { publicKey: pub, privateKey: priv };
  if (isProd()) return null;
  if (devKeys) return devKeys;
  const row = await db.setting.findUnique({ where: { key: "push.vapid.dev" } });
  if (row) return (devKeys = JSON.parse(row.value));
  const k = makeVapidKeys();
  await db.setting.upsert({ where: { key: "push.vapid.dev" }, update: {}, create: { key: "push.vapid.dev", value: JSON.stringify(k) } });
  return (devKeys = k);
}

const subject = () => process.env.VAPID_SUBJECT || siteUrl();

/** Whether the store offers push right now (switched on and keys available). */
export async function pushAvailable() {
  const [s, k] = await Promise.all([getSettings(), vapidKeys()]);
  return s.pushOn === 1 && !!k;
}

type Sub = { id: string; endpoint: string; p256dh: string; auth: string };
type Outcome = "sent" | "gone" | "failed";

async function sendOne(sub: Sub, payload: PushPayload, keys: { publicKey: string; privateKey: string }, ttl: number): Promise<Outcome> {
  try {
    const body = encryptPayload(Buffer.from(JSON.stringify(payload)), sub.p256dh, sub.auth);
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers: { TTL: String(ttl), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", Urgency: "normal", Authorization: vapidAuthHeader(sub.endpoint, keys, subject()) },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404 || res.status === 410) return "gone";
    return res.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}

/**
 * Sends one push to every matching subscription (10 at a time) and logs a PushMessage with counts.
 * Subscriptions the push service no longer knows are deleted; after 5 failures in a row too.
 */
export async function sendPush(where: Prisma.PushSubscriptionWhereInput, payload: PushPayload, kind: "ORDER" | "CAMPAIGN" | "TEST", actor: string, ttl = 24 * 3600) {
  const keys = await vapidKeys();
  if (!keys) return { sent: 0, failed: 0, removed: 0, skipped: "no-keys" as const };
  const subs = await db.pushSubscription.findMany({ where, select: { id: true, endpoint: true, p256dh: true, auth: true } });
  let sent = 0, failed = 0, removed = 0;
  for (let i = 0; i < subs.length; i += 10) {
    const batch = subs.slice(i, i + 10);
    const results = await Promise.all(batch.map((s) => sendOne(s, payload, keys, ttl)));
    for (let j = 0; j < batch.length; j++) {
      const s = batch[j], r = results[j];
      if (r === "sent") { sent++; await db.pushSubscription.update({ where: { id: s.id }, data: { lastSentAt: new Date(), failures: 0 } }); }
      else if (r === "gone") { removed++; await db.pushSubscription.deleteMany({ where: { id: s.id } }); }
      else {
        failed++;
        const u = await db.pushSubscription.update({ where: { id: s.id }, data: { failures: { increment: 1 } } });
        if (u.failures >= 5) { removed++; await db.pushSubscription.delete({ where: { id: s.id } }); }
      }
    }
  }
  if (subs.length) await db.pushMessage.create({ data: { kind, title: payload.title, body: payload.body, url: payload.url, sent, failed, removed, createdBy: actor } });
  return { sent, failed, removed, skipped: null };
}

/** Order status push to the customer's own devices (called from notifyOrderStatus). Never throws. */
export async function pushOrderStatus(order: { number: string; userId?: string | null }, status: string) {
  try {
    if (!order.userId) return;
    const text = orderPushText(status, order.number);
    if (!text) return;
    const s = await getSettings();
    if (s.pushOn !== 1 || s.pushOrderUpdates !== 1) return;
    if (!(await db.pushSubscription.count({ where: { userId: order.userId, orders: true } }))) return;
    await sendPush({ userId: order.userId, orders: true }, { ...text, url: `/order/${order.number}`, tag: `order-${order.number}` }, "ORDER", "system");
  } catch (e) {
    console.warn(`[push] order ${order.number}: ${e instanceof Error ? e.message : e}`);
  }
}
