"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { pushAvailable, sendPush } from "@/lib/messaging/webPush";
import { cleanPush } from "@/lib/messaging/webPushRules";

type Result = { error?: string; ok?: string };
const MAX_PER_DAY = 2;

/** Sends an offer / news push to everyone who allowed offers (or only signed-in customers). Admins and managers. */
export async function sendPushCampaign(_prev: Result | undefined, fd: FormData): Promise<Result> {
  const u = await requireStaff("customers");
  if (!u) return { error: "You don't have access to this area" };
  if (u.mustChangePassword) return { error: "Set your own password first" };
  if (!["ADMIN", "MANAGER"].includes(u.role)) return { error: "Only admins and managers can send push notifications" };
  if (!(await pushAvailable())) return { error: "Push notifications are switched off or the VAPID keys are missing" };
  const p = cleanPush({ title: String(fd.get("title") ?? ""), body: String(fd.get("body") ?? ""), url: String(fd.get("url") ?? "") });
  if ("error" in p) return { error: p.error };
  const today = await db.pushMessage.count({ where: { kind: "CAMPAIGN", createdAt: { gte: new Date(Date.now() - 24 * 3600_000) } } });
  if (today >= MAX_PER_DAY) return { error: `At most ${MAX_PER_DAY} offer notifications in 24 hours, so people don't switch them off. Try again later.` };
  const signedInOnly = fd.get("audience") === "customers";
  const where = { offers: true, ...(signedInOnly ? { userId: { not: null } } : {}) };
  const count = await db.pushSubscription.count({ where });
  if (!count) return { error: "Nobody has allowed offer notifications yet" };
  const r = await sendPush(where, { ...p, tag: "offer" }, "CAMPAIGN", u.phone, 3 * 24 * 3600);
  await logActivity(u.phone, "customers", "sent push notification", { target: p.title, detail: `${r.sent} sent, ${r.failed} failed, ${r.removed} removed · ${p.url}` });
  revalidatePath("/admin/push");
  return { ok: `Sent to ${r.sent} device${r.sent === 1 ? "" : "s"}${r.failed ? `, ${r.failed} failed` : ""}${r.removed ? `, ${r.removed} no longer subscribed (removed)` : ""}.` };
}
