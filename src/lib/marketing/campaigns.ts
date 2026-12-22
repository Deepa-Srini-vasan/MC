import crypto from "node:crypto";
import { db } from "@/lib/core/db";
import { notify } from "@/lib/messaging/notify";
import { siteUrl } from "@/lib/core/site";
import { renderMessage } from "@/lib/marketing/campaignText";
import { cleanCode, tagLink } from "@/lib/marketing/utm";
import { COUNTED, VALID_PHONE, parseSegment, segmentUserIds } from "@/lib/marketing/segments";

/**
 * Broadcast sending engine.
 *
 * 1. Start: the campaign is claimed (DRAFT/SCHEDULED → SENDING in one conditional update, so two
 *    workers can't both start it) and everyone in the segment at that moment is copied into
 *    CampaignRecipient in one transaction (the "snapshot").
 * 2. Batches: each run sends up to BATCH_SIZE pending recipients. A recipient is claimed by
 *    stamping sentAt on a row that is still PENDING with no sentAt, so a recipient is never
 *    messaged twice even if "Send now" and the scheduled job overlap, and a crash mid-send never
 *    causes a resend (a claimed-but-unfinished row is later marked FAILED, not retried).
 * 3. Opt-out, block and phone are checked again just before each message.
 * 4. When nothing is pending the campaign becomes SENT.
 */

export const BATCH_SIZE = 50;
export const MAX_BATCHES_PER_RUN = 6;
const SEND_GAP_MS = Number(process.env.CAMPAIGN_SEND_GAP_MS ?? 100);
export const CONVERSION_DAYS = 7;
export { renderMessage, OPT_OUT_LINE, PLACEHOLDERS } from "@/lib/marketing/campaignText";
const STALE_CLAIM_MS = 10 * 60_000;

export const SENDER_ROLES = ["ADMIN", "MANAGER"];
export const canSend = (role: string) => SENDER_ROLES.includes(role);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Full link for a campaign: relative paths get the store address in front. */
export function absoluteLink(link: string | null | undefined) {
  if (!link) return "";
  return link.startsWith("/") ? `${siteUrl()}${link}` : link;
}

/**
 * The broadcast's link with campaign tags (utm_source=whatsapp|sms, utm_medium=broadcast,
 * utm_campaign=<broadcast name, short>), so orders from it show in Reports → Sales by campaign.
 * Only store links are tagged; the same for everyone (no personal data).
 */
export function campaignLink(c: { link: string | null | undefined; channel: string; name: string }) {
  return tagLink(absoluteLink(c.link), { source: c.channel === "SMS" ? "sms" : "whatsapp", medium: "broadcast", campaign: cleanCode(c.name)?.slice(0, 30) }, siteUrl());
}

/** Each customer's opt-out link. Reuses the cart-reminder unsubscribe page, which works by a per-customer token. */
export async function optOutUrl(userId: string) {
  const snap = await db.cartSnapshot.upsert({
    where: { userId },
    update: {},
    create: { userId, lines: "[]", valuePaise: 0, token: crypto.randomBytes(16).toString("hex") },
    select: { token: true },
  });
  return `${siteUrl()}/unsubscribe/${snap.token}`;
}

/** Copies the audience into CampaignRecipient (once). Returns the audience size. */
async function snapshot(campaignId: string, segmentJson: string, now: Date) {
  const existing = await db.campaignRecipient.count({ where: { campaignId } });
  if (existing) return existing;
  const parsed = parseSegment(segmentJson);
  if (!parsed.segment) throw new Error(parsed.error);
  const ids = await segmentUserIds(parsed.segment, now);
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, phone: true } }) : [];
  await db.$transaction(async (tx) => {
    // Re-check inside the transaction so two workers can't both insert
    if (await tx.campaignRecipient.count({ where: { campaignId } })) return;
    for (let i = 0; i < users.length; i += 500) {
      await tx.campaignRecipient.createMany({ data: users.slice(i, i + 500).map((u) => ({ campaignId, userId: u.id, phone: u.phone })) });
    }
    await tx.campaign.update({ where: { id: campaignId }, data: { audienceCount: users.length } });
  });
  return users.length;
}

/** Moves a DRAFT or SCHEDULED campaign to SENDING and snapshots its audience. Returns false if it was already started. */
export async function startCampaign(campaignId: string, now = new Date()) {
  const claimed = await db.campaign.updateMany({
    where: { id: campaignId, status: { in: ["DRAFT", "SCHEDULED"] } },
    data: { status: "SENDING", startedAt: now },
  });
  if (!claimed.count) return false;
  const c = await db.campaign.findUniqueOrThrow({ where: { id: campaignId } });
  await snapshot(c.id, c.segment, now);
  return true;
}

/** Recomputes the campaign's counters from its recipients. */
async function refreshCounts(campaignId: string) {
  const g = await db.campaignRecipient.groupBy({ by: ["status"], where: { campaignId }, _count: { _all: true } });
  const n = (s: string) => g.find((x) => x.status === s)?._count._all ?? 0;
  await db.campaign.update({ where: { id: campaignId }, data: { sentCount: n("SENT"), failedCount: n("FAILED"), skippedCount: n("SKIPPED") } });
}

/** Sends one batch for a SENDING campaign. Safe to call repeatedly and concurrently. */
export async function sendBatch(campaignId: string, size = BATCH_SIZE, now = new Date()) {
  const c = await db.campaign.findUnique({ where: { id: campaignId } });
  if (!c || c.status !== "SENDING") return { sent: 0, failed: 0, skipped: 0, done: true };
  // Resume an interrupted start (claimed but snapshot not written)
  await snapshot(c.id, c.segment, c.startedAt ?? now);

  const pending = await db.campaignRecipient.findMany({
    where: { campaignId, status: "PENDING", sentAt: null },
    orderBy: { id: "asc" },
    take: size,
  });
  const userIds = pending.map((p) => p.userId);
  const [users, pts] = await Promise.all([
    db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, phone: true, role: true, blocked: true, marketingOptOut: true, loyaltyTier: true, deletedAt: true } }),
    db.loyaltyEntry.groupBy({ by: ["userId"], where: { userId: { in: userIds } }, _sum: { points: true } }),
  ]);
  const userOf = new Map(users.map((u) => [u.id, u]));
  const ptsOf = new Map(pts.map((p) => [p.userId, Math.max(0, p._sum.points ?? 0)]));
  const link = campaignLink(c);

  let sent = 0, failed = 0, skipped = 0;
  for (const [i, r] of pending.entries()) {
    // Stop promptly if staff cancelled the broadcast mid-batch
    if (i > 0 && i % 10 === 0 && (await db.campaign.count({ where: { id: campaignId, status: "SENDING" } })) === 0) break;
    // Claim: only one worker can stamp a still-unclaimed recipient
    const claim = await db.campaignRecipient.updateMany({ where: { id: r.id, status: "PENDING", sentAt: null }, data: { sentAt: new Date() } });
    if (!claim.count) continue;
    const u = userOf.get(r.userId);
    const reason = !u ? "Customer no longer exists"
      : u.deletedAt ? "Account deleted"
      : u.role !== "CUSTOMER" ? "Not a customer account"
      : u.marketingOptOut ? "Opted out of offers"
      : u.blocked ? "Customer is blocked"
      : !VALID_PHONE.test(u.phone) ? "No valid mobile number"
      : null;
    if (reason || !u) {
      await db.campaignRecipient.update({ where: { id: r.id }, data: { status: "SKIPPED", error: reason, sentAt: null } });
      skipped++;
      continue;
    }
    try {
      const body = renderMessage(c.message, { name: u.name, points: ptsOf.get(u.id) ?? 0, tier: u.loyaltyTier, coupon: c.couponCode, link, optout: await optOutUrl(u.id) });
      await notify(c.channel === "SMS" ? "SMS" : "WHATSAPP", u.phone, `broadcast:${c.id}`, body);
      await db.campaignRecipient.update({ where: { id: r.id }, data: { status: "SENT", phone: u.phone, sentAt: new Date() } });
      sent++;
    } catch (e) {
      await db.campaignRecipient.update({ where: { id: r.id }, data: { status: "FAILED", error: (e instanceof Error ? e.message : "Send failed").slice(0, 200) } });
      failed++;
    }
    if (SEND_GAP_MS > 0) await sleep(SEND_GAP_MS);
  }

  // Rows claimed by a worker that died mid-send: never resend, mark as failed.
  await db.campaignRecipient.updateMany({
    where: { campaignId, status: "PENDING", sentAt: { lt: new Date(Date.now() - STALE_CLAIM_MS) } },
    data: { status: "FAILED", error: "Interrupted while sending; not retried to avoid a duplicate" },
  });
  await refreshCounts(campaignId);
  const left = await db.campaignRecipient.count({ where: { campaignId, status: "PENDING" } });
  if (!left) await db.campaign.updateMany({ where: { id: campaignId, status: "SENDING" }, data: { status: "SENT", sentAt: new Date() } });
  return { sent, failed, skipped, done: !left };
}

/**
 * Marks recipients who placed a counted order within CONVERSION_DAYS of their message.
 * Only looks at messages from the last CONVERSION_DAYS + 1 days (older ones can't change).
 */
export async function markConversions(now = new Date()) {
  const since = new Date(now.getTime() - (CONVERSION_DAYS + 1) * 86_400_000);
  const recips = await db.campaignRecipient.findMany({
    where: { status: "SENT", orderedAfter: false, sentAt: { gte: since } },
    select: { id: true, userId: true, sentAt: true },
  });
  if (!recips.length) return { marked: 0 };
  const orders = await db.order.findMany({
    where: { ...COUNTED, userId: { in: [...new Set(recips.map((r) => r.userId))] }, createdAt: { gte: since } },
    select: { userId: true, createdAt: true },
  });
  const win = CONVERSION_DAYS * 86_400_000;
  const hit = recips.filter((r) => r.sentAt && orders.some((o) => o.userId === r.userId && o.createdAt > r.sentAt! && +o.createdAt - +r.sentAt! <= win));
  if (hit.length) await db.campaignRecipient.updateMany({ where: { id: { in: hit.map((h) => h.id) } }, data: { orderedAfter: true } });
  return { marked: hit.length };
}

/** Orders and revenue from recipients within CONVERSION_DAYS of their message, per campaign. */
export async function conversionStats(campaignIds: string[]) {
  const out = new Map<string, { buyers: number; orders: number; revenuePaise: number }>();
  if (!campaignIds.length) return out;
  const recips = await db.campaignRecipient.findMany({
    where: { campaignId: { in: campaignIds }, status: "SENT", orderedAfter: true },
    select: { campaignId: true, userId: true, sentAt: true },
  });
  const minSent = recips.reduce<Date | null>((m, r) => (r.sentAt && (!m || r.sentAt < m) ? r.sentAt : m), null);
  const orders = recips.length
    ? await db.order.findMany({ where: { ...COUNTED, userId: { in: [...new Set(recips.map((r) => r.userId))] }, createdAt: { gte: minSent ?? new Date(0) } }, select: { userId: true, createdAt: true, totalPaise: true } })
    : [];
  const win = CONVERSION_DAYS * 86_400_000;
  for (const id of campaignIds) out.set(id, { buyers: 0, orders: 0, revenuePaise: 0 });
  for (const r of recips) {
    if (!r.sentAt) continue;
    const mine = orders.filter((o) => o.userId === r.userId && o.createdAt > r.sentAt! && +o.createdAt - +r.sentAt! <= win);
    const s = out.get(r.campaignId)!;
    s.buyers++;
    s.orders += mine.length;
    s.revenuePaise += mine.reduce((t, o) => t + o.totalPaise, 0);
  }
  return out;
}

/** The scheduled job: starts due campaigns, continues sending ones, then updates conversions. */
export async function runCampaigns(now = new Date()) {
  const due = await db.campaign.findMany({ where: { status: "SCHEDULED", scheduledAt: { lte: now } }, select: { id: true } });
  let started = 0;
  for (const c of due) if (await startCampaign(c.id, now)) started++;

  const sending = await db.campaign.findMany({ where: { status: "SENDING" }, select: { id: true }, orderBy: { startedAt: "asc" } });
  const totals = { sent: 0, failed: 0, skipped: 0, finished: 0 };
  for (const c of sending) {
    for (let i = 0; i < MAX_BATCHES_PER_RUN; i++) {
      const r = await sendBatch(c.id, BATCH_SIZE, now);
      totals.sent += r.sent; totals.failed += r.failed; totals.skipped += r.skipped;
      if (r.done) { totals.finished++; break; }
    }
  }
  const conv = await markConversions(now);
  return { started, campaigns: sending.length, ...totals, conversionsMarked: conv.marked };
}
