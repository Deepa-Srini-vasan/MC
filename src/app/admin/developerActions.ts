"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { API_LIMITS, isApiScope, isWebhookEvent, newApiKey, newWebhookSecret, webhookUrlProblem } from "@/lib/auth/apiRules";
import { deliver } from "@/lib/messaging/webhooks";

/**
 * Developers & API (Admin). Settings-area staff only; every change is in the Activity log (never a key or secret).
 * A new key or webhook secret is returned once in `reveal` for the page to show; it's never shown again.
 */
export type DevResult = { error?: string; ok?: string; reveal?: { label: string; value: string } } | undefined;

async function guard() {
  const u = await requireStaff("settings");
  if (!u) throw new Error("You don't have access to this area");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  return u;
}
const refresh = () => revalidatePath("/admin/developers");
const name = (fd: FormData) => String(fd.get("name") ?? "").trim().replace(/\s+/g, " ").slice(0, API_LIMITS.nameMax);

export async function createApiKey(_prev: DevResult, fd: FormData): Promise<DevResult> {
  const u = await guard();
  const n = name(fd);
  if (n.length < 2) return { error: "Name the key after what uses it, e.g. Tally sync." };
  const scopes = fd.getAll("scopes").map(String).filter(isApiScope);
  if (!scopes.length) return { error: "Tick at least one thing the key may read." };
  if ((await db.apiKey.count({ where: { revokedAt: null } })) >= API_LIMITS.maxKeys) return { error: `At most ${API_LIMITS.maxKeys} active keys. Revoke one you no longer use.` };
  const k = newApiKey();
  const row = await db.apiKey.create({ data: { name: n, prefix: k.prefix, keyHash: k.hash, scopes: scopes.join(","), createdBy: u.phone } });
  await logActivity(u.phone, "settings", "created an API key", { target: n, targetId: row.id, detail: `${k.prefix}… · ${scopes.join(", ")}` });
  refresh();
  return { ok: `Created “${n}”. Copy the key now: it won't be shown again.`, reveal: { label: "API key", value: k.key } };
}

export async function revokeApiKey(_prev: DevResult, fd: FormData): Promise<DevResult> {
  const u = await guard();
  const id = String(fd.get("id") ?? "");
  const k = await db.apiKey.findUnique({ where: { id } });
  if (!k || k.revokedAt) return { error: "Already revoked." };
  await db.apiKey.update({ where: { id }, data: { revokedAt: new Date() } });
  await logActivity(u.phone, "settings", "revoked an API key", { target: k.name, targetId: id, detail: `${k.prefix}…` });
  refresh();
  return { ok: `Revoked “${k.name}”. Anything using it stops working now.` };
}

export async function createWebhook(_prev: DevResult, fd: FormData): Promise<DevResult> {
  const u = await guard();
  const url = String(fd.get("url") ?? "").trim();
  const problem = webhookUrlProblem(url, process.env.NODE_ENV === "production");
  if (problem) return { error: problem };
  const events = fd.getAll("events").map(String).filter(isWebhookEvent);
  if (!events.length) return { error: "Tick at least one event." };
  if ((await db.webhook.count()) >= API_LIMITS.maxWebhooks) return { error: `At most ${API_LIMITS.maxWebhooks} webhooks.` };
  const secret = newWebhookSecret();
  const w = await db.webhook.create({ data: { url, events: events.join(","), secret, createdBy: u.phone } });
  await logActivity(u.phone, "settings", "added a webhook", { target: new URL(url).host, targetId: w.id, detail: events.join(", ") });
  refresh();
  return { ok: "Webhook added. Copy the signing secret now: it won't be shown again.", reveal: { label: "Signing secret", value: secret } };
}

export async function toggleWebhook(_prev: DevResult, fd: FormData): Promise<DevResult> {
  const u = await guard();
  const w = await db.webhook.findUnique({ where: { id: String(fd.get("id") ?? "") } });
  if (!w) return { error: "This webhook no longer exists." };
  await db.webhook.update({ where: { id: w.id }, data: { active: !w.active, failCount: 0 } });
  await logActivity(u.phone, "settings", w.active ? "paused a webhook" : "turned on a webhook", { target: new URL(w.url).host, targetId: w.id });
  refresh();
  return { ok: w.active ? "Paused." : "Turned on." };
}

export async function deleteWebhook(_prev: DevResult, fd: FormData): Promise<DevResult> {
  const u = await guard();
  const w = await db.webhook.delete({ where: { id: String(fd.get("id") ?? "") } }).catch(() => null);
  if (!w) return { error: "Already deleted." };
  await logActivity(u.phone, "settings", "deleted a webhook", { target: new URL(w.url).host, targetId: w.id });
  refresh();
  return { ok: "Deleted." };
}

/** Sends a "ping" event (no customer data) so staff can check their receiver and its signature check. */
export async function testWebhook(_prev: DevResult, fd: FormData): Promise<DevResult> {
  await guard();
  const w = await db.webhook.findUnique({ where: { id: String(fd.get("id") ?? "") } });
  if (!w) return { error: "This webhook no longer exists." };
  const r = await deliver(w, "ping", null, { message: "Test from Nutri Foodzee. If you can read this, your webhook works." });
  refresh();
  return r.error ? { error: `Test failed: ${r.error}.` } : { ok: `Test delivered (HTTP ${r.status}).` };
}
