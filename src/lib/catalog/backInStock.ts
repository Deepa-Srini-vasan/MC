import crypto from "node:crypto";
import { db } from "@/lib/core/db";
import { visibleProductWhere } from "@/lib/catalog/catalog";
import { notify } from "@/lib/messaging/notify";
import { siteUrl } from "@/lib/core/site";

/**
 * Back-in-stock alerts: shoppers ask to be told when an out-of-stock pack returns.
 * One WhatsApp per phone number lists every pack of theirs that is back, then each alert is
 * marked notified (alerts are one-time; asking again re-arms it).
 */

/** Most alerts one phone number can have waiting at once. */
export const MAX_ACTIVE_PER_PHONE = 20;
/** Phone numbers messaged per run; the rest go out on the next run. */
export const SEND_BATCH = 50;

/** Pack sizes (of those given, or all) that can be sold right now. */
export async function sellableVariantIds(variantIds?: string[]) {
  const now = new Date();
  const rows = await db.variant.findMany({
    where: {
      ...(variantIds ? { id: { in: variantIds } } : {}),
      isActive: true,
      product: visibleProductWhere(now),
      batches: { some: { expiryDate: { gt: now }, recalledAt: null, qtyOnHand: { gt: 0 } } },
    },
    select: { id: true },
  });
  return new Set(rows.map((r) => r.id));
}

export type SubscribeResult =
  | { ok: true; status: "added" | "already" }
  | { ok: false; status: "in_stock" | "not_found" | "too_many"; error: string };

/** Adds (or re-arms) an alert for this phone and pack. */
export async function subscribeStockAlert(variantId: string, phone: string, userId: string | null): Promise<SubscribeResult> {
  const v = await db.variant.findFirst({ where: { id: variantId, isActive: true, product: visibleProductWhere() }, select: { id: true } });
  if (!v) return { ok: false, status: "not_found", error: "That pack is no longer sold." };
  if ((await sellableVariantIds([variantId])).size) return { ok: false, status: "in_stock", error: "Good news, this pack is in stock now. Add it to your cart." };
  const existing = await db.stockAlert.findUnique({ where: { variantId_phone: { variantId, phone } } });
  if (existing && !existing.notifiedAt) {
    if (userId && !existing.userId) await db.stockAlert.update({ where: { id: existing.id }, data: { userId } });
    return { ok: true, status: "already" };
  }
  const active = await db.stockAlert.count({ where: { phone, notifiedAt: null } });
  if (active >= MAX_ACTIVE_PER_PHONE) {
    return { ok: false, status: "too_many", error: `This number is already waiting on ${MAX_ACTIVE_PER_PHONE} items. Cancel one from your account before adding another.` };
  }
  if (existing) {
    await db.stockAlert.update({ where: { id: existing.id }, data: { notifiedAt: null, createdAt: new Date(), userId: userId ?? existing.userId } });
  } else {
    await db.stockAlert.create({ data: { variantId, phone, userId } });
  }
  return { ok: true, status: "added" };
}

/** Removes waiting alerts for a phone: one pack, or all of them. Returns how many were removed. */
export async function unsubscribeStockAlert(phone: string, variantId?: string) {
  const r = await db.stockAlert.deleteMany({ where: { phone, notifiedAt: null, ...(variantId ? { variantId } : {}) } });
  return r.count;
}

/* ---------- Stop link in the message (no phone number in the URL) ---------- */

const sign = (alertId: string) =>
  crypto.createHmac("sha256", process.env.SESSION_SECRET || "dev-secret").update(`stock-alert-stop:${alertId}`).digest("base64url").slice(0, 22);

export const stopLink = (alertId: string) => `${siteUrl()}/api/stock-alerts/stop?a=${encodeURIComponent(alertId)}&t=${sign(alertId)}`;

export function checkStopToken(alertId: string, token: string) {
  const want = Buffer.from(sign(alertId));
  const got = Buffer.from(token);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

/* ---------- Sending ---------- */

function buildMessage(items: { name: string; label: string; slug: string }[], stopUrl: string) {
  const lines = [items.length === 1 ? "Good news from Nutri Foodzee! It's back in stock:" : "Good news from Nutri Foodzee! These are back in stock:", ""];
  for (const i of items) lines.push(`• ${i.name} (${i.label}): ${siteUrl()}/p/${i.slug}`);
  lines.push(
    "",
    "Stock can run out quickly, so grab yours soon.",
    "This was a one-time alert, so we won't message you again about these.",
    `Didn't ask for this, or want to cancel your other waiting alerts? ${stopUrl}`,
  );
  return lines.join("\n");
}

/**
 * Sends alerts whose pack is sellable again. Looks only at the given packs when variantIds is passed.
 * Each phone gets one message listing all its packs that are back. At most SEND_BATCH phones per run.
 */
export async function notifyBackInStock(variantIds?: string[]) {
  const waitingVariants = await db.stockAlert.findMany({
    where: { notifiedAt: null, ...(variantIds ? { variantId: { in: variantIds } } : {}) },
    select: { variantId: true },
    distinct: ["variantId"],
  });
  if (!waitingVariants.length) return { messages: 0, alerts: 0, more: false };
  const sellable = await sellableVariantIds(waitingVariants.map((w) => w.variantId));
  if (!sellable.size) return { messages: 0, alerts: 0, more: false };

  const due = await db.stockAlert.findMany({
    where: { notifiedAt: null, variantId: { in: [...sellable] } },
    orderBy: { createdAt: "asc" },
    include: { variant: { select: { label: true, product: { select: { name: true, slug: true } } } } },
  });
  const byPhone = new Map<string, typeof due>();
  for (const a of due) byPhone.set(a.phone, [...(byPhone.get(a.phone) ?? []), a]);
  const phones = [...byPhone.keys()];

  let messages = 0;
  let alerts = 0;
  for (const phone of phones.slice(0, SEND_BATCH)) {
    const list = byPhone.get(phone)!;
    // Claim first, so two runs at the same time never message the same person twice.
    const claimed = await db.stockAlert.updateMany({ where: { id: { in: list.map((a) => a.id) }, notifiedAt: null }, data: { notifiedAt: new Date() } });
    if (claimed.count === 0) continue;
    const items = list.map((a) => ({ name: a.variant.product.name, label: a.variant.label, slug: a.variant.product.slug }));
    try {
      await notify("WHATSAPP", phone, "back_in_stock", buildMessage(items, stopLink(list[0].id)));
      messages++;
      alerts += claimed.count;
    } catch (e) {
      // Put them back so the next run tries again.
      await db.stockAlert.updateMany({ where: { id: { in: list.map((a) => a.id) } }, data: { notifiedAt: null } });
      console.error("back-in-stock message failed", e);
    }
  }
  return { messages, alerts, more: phones.length > SEND_BATCH };
}

/** Fire-and-forget trigger for actions that just put stock back. Never throws. */
export function kickBackInStock(variantIds?: string[]) {
  notifyBackInStock(variantIds).catch((e) => console.error("back-in-stock check failed", e));
}

/** What the product page needs for its "Notify me" buttons. Only the last 4 digits of the phone reach the browser. */
export async function notifyInfoFor(userId: string | null | undefined, variantIds: string[]) {
  const user = userId ? await db.user.findUnique({ where: { id: userId }, select: { phone: true, blocked: true, role: true } }) : null;
  if (!user || (user.role === "CUSTOMER" && user.blocked)) return { loggedIn: false, phoneHint: null, waiting: [] as string[] };
  const waiting = variantIds.length
    ? await db.stockAlert.findMany({ where: { phone: user.phone, notifiedAt: null, variantId: { in: variantIds } }, select: { variantId: true } })
    : [];
  return { loggedIn: true, phoneHint: `••••••${user.phone.slice(-4)}`, waiting: waiting.map((w) => w.variantId) };
}
