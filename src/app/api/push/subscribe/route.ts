import { NextResponse } from "next/server";
import { readSession } from "@/lib/auth/auth";
import { db } from "@/lib/core/db";
import { limitRequest } from "@/lib/core/rateLimit";
import { pushAvailable, vapidKeys } from "@/lib/messaging/webPush";
import { deviceLabel, subscriptionProblem } from "@/lib/messaging/webPushRules";

/**
 * Browser push subscriptions (src/lib/messaging/webPush.ts).
 *   GET                       → { on, publicKey } (publicKey only when push is on)
 *   POST   { subscription, offers? } → save / refresh this browser; linked to the signed-in customer
 *   PATCH  { endpoint, orders?, offers? } → change what this browser gets
 *   DELETE { endpoint }       → forget this browser
 * The endpoint (a long random address from the browser's push service) identifies the browser.
 */
const allowLocal = process.env.NODE_ENV !== "production";
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function GET(req: Request) {
  const on = await pushAvailable();
  const endpoint = new URL(req.url).searchParams.get("endpoint");
  const sub = on && endpoint && endpoint.length < 1000 ? await db.pushSubscription.findUnique({ where: { endpoint }, select: { orders: true, offers: true, userId: true } }) : null;
  return NextResponse.json(
    { on, publicKey: on ? (await vapidKeys())?.publicKey : null, subscribed: !!sub, orders: sub?.orders ?? null, offers: sub?.offers ?? null, linked: !!sub?.userId },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: Request) {
  const limited = limitRequest(req, "push");
  if (limited) return limited;
  if (!(await pushAvailable())) return bad("Notifications are switched off", 403);
  const body = await req.json().catch(() => null);
  const problem = subscriptionProblem(body?.subscription, allowLocal);
  if (problem) return bad(problem);
  const { endpoint, keys } = body.subscription as { endpoint: string; keys: { p256dh: string; auth: string } };
  const uid = (await readSession())?.uid ?? null;
  const device = deviceLabel(req.headers.get("user-agent"))?.slice(0, 60) ?? null;
  const offers = body?.offers !== false;
  const existing = await db.pushSubscription.findUnique({ where: { endpoint }, select: { id: true } });
  if (!existing && (await db.pushSubscription.count({ where: uid ? { userId: uid } : { id: "-" } })) >= 10) return bad("Too many devices on this account. Turn notifications off on an old one first.");
  await db.pushSubscription.upsert({
    where: { endpoint },
    update: { p256dh: keys.p256dh, auth: keys.auth, device, failures: 0, ...(uid ? { userId: uid } : {}) },
    create: { endpoint, p256dh: keys.p256dh, auth: keys.auth, device, userId: uid, offers },
  });
  return NextResponse.json({ ok: true, linked: !!uid });
}

export async function PATCH(req: Request) {
  const limited = limitRequest(req, "push");
  if (limited) return limited;
  const body = await req.json().catch(() => null);
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint.slice(0, 1000) : "";
  const data: { orders?: boolean; offers?: boolean } = {};
  if (typeof body?.orders === "boolean") data.orders = body.orders;
  if (typeof body?.offers === "boolean") data.offers = body.offers;
  if (!endpoint || !Object.keys(data).length) return bad("Nothing to change");
  const r = await db.pushSubscription.updateMany({ where: { endpoint }, data });
  return r.count ? NextResponse.json({ ok: true }) : bad("Not subscribed", 404);
}

export async function DELETE(req: Request) {
  const limited = limitRequest(req, "push");
  if (limited) return limited;
  const body = await req.json().catch(() => null);
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint.slice(0, 1000) : "";
  if (!endpoint) return bad("Missing endpoint");
  await db.pushSubscription.deleteMany({ where: { endpoint } });
  return NextResponse.json({ ok: true });
}
