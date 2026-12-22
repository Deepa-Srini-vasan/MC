import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import { db } from "@/lib/core/db";
import { orderInclude, orderPayload } from "@/lib/auth/apiV1";
import { API_LIMITS, isPrivateAddress, isWebhookEvent, parseList, signPayload, webhookUrlProblem, type WebhookEvent } from "@/lib/auth/apiRules";

/**
 * Outgoing webhooks (Admin → Developers). For each event we POST JSON to every active webhook that wants it:
 *   { "id": "evt_…", "event": "order.status_changed", "created_at": "…", "data": { "order": {…}, "previous_status": "PACKED" } }
 * Headers: X-NFZ-Event, X-NFZ-Delivery, X-NFZ-Timestamp, X-NFZ-Signature (see src/lib/auth/apiRules.ts signPayload).
 * One attempt per event with a 5-second timeout; redirects aren't followed; the address is resolved and
 * refused if it points at a private network (production). 20 failures in a row switch the webhook off.
 * Emitting never throws and never delays the order: deliveries run after the caller returns.
 */

const PROD = process.env.NODE_ENV === "production";

async function addressProblem(url: string): Promise<string | null> {
  const p = webhookUrlProblem(url, PROD);
  if (p) return p;
  if (!PROD) return null;
  const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map((r) => r.address);
  if (!ips.length) return "The address doesn't resolve.";
  return ips.some(isPrivateAddress) ? "The address resolves to a private network." : null;
}

type Hook = { id: string; url: string; secret: string; failCount: number };

/** Sends one delivery and records it. Returns the HTTP status (0 = no answer) and any error. */
export async function deliver(hook: Hook, event: string, ref: string | null, data: unknown): Promise<{ status: number; error: string | null }> {
  const started = Date.now();
  const body = JSON.stringify({ id: `evt_${crypto.randomBytes(12).toString("hex")}`, event, created_at: new Date().toISOString(), data });
  const ts = Math.floor(Date.now() / 1000);
  let status = 0;
  let error: string | null = await addressProblem(hook.url);
  if (!error) {
    try {
      const res = await fetch(hook.url, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(API_LIMITS.webhookTimeoutMs),
        headers: {
          "Content-Type": "application/json", "User-Agent": "NutriFoodzee-Webhooks/1",
          "X-NFZ-Event": event, "X-NFZ-Delivery": crypto.randomUUID(), "X-NFZ-Timestamp": String(ts), "X-NFZ-Signature": signPayload(hook.secret, ts, body),
        },
        body,
      });
      status = res.status;
      if (status < 200 || status >= 300) error = status >= 300 && status < 400 ? "Redirects aren't followed. Use the final address." : `Answered ${status}`;
      await res.body?.cancel().catch(() => {});
    } catch (e) {
      error = e instanceof Error && e.name === "TimeoutError" ? "No answer within 5 seconds" : "Couldn't connect";
    }
  }
  const ok = !error;
  await db.webhookDelivery.create({ data: { webhookId: hook.id, event, ref, status, error, ms: Date.now() - started } }).catch(() => {});
  const fails = ok ? 0 : hook.failCount + 1;
  await db.webhook.update({ where: { id: hook.id }, data: { failCount: fails, ...(fails >= API_LIMITS.webhookMaxFailures ? { active: false } : {}) } }).catch(() => {});
  // Keep two weeks of delivery history.
  await db.webhookDelivery.deleteMany({ where: { webhookId: hook.id, createdAt: { lt: new Date(Date.now() - 14 * 86_400_000) } } }).catch(() => {});
  return { status, error };
}

async function emit(event: WebhookEvent, orderId: string, extra: Record<string, unknown>) {
  const hooks = (await db.webhook.findMany({ where: { active: true } })).filter((h) => parseList(h.events, isWebhookEvent).includes(event));
  if (!hooks.length) return;
  const o = await db.order.findUnique({ where: { id: orderId }, include: orderInclude });
  if (!o) return;
  const data = { order: orderPayload(o), ...extra };
  await Promise.allSettled(hooks.map((h) => deliver(h, event, o.number, data)));
}

/** Fire-and-forget: tells webhooks about an order event without slowing down or breaking the caller. */
export function emitOrderEvent(event: WebhookEvent, orderId: string, extra: Record<string, unknown> = {}) {
  void emit(event, orderId, extra).catch((e) => console.error("webhook emit failed", e));
}
