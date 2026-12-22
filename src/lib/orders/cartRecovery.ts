import { BUNDLE_ID_RE, BUNDLE_KEY_RE } from "@/lib/catalog/bundleMath";
import crypto from "node:crypto";
import { db } from "@/lib/core/db";
import { notify } from "@/lib/messaging/notify";
import { getSettings } from "@/lib/core/settings";
import { quoteCart } from "@/lib/catalog/pricing";
import { rupees } from "@/lib/core/money";
import { tagLink } from "@/lib/marketing/utm";

const site = () => process.env.SITE_URL || "http://localhost:3000";
/** Packs in a build-your-own box also carry bundleId + bundleKey (kept so the box survives a sync). */
type Line = { variantId: string; qty: number; bundleId?: string | null; bundleKey?: string | null };

/** Saves a logged-in customer's cart so it follows them across devices and can be recovered. */
export async function saveCart(userId: string, lines: Line[]) {
  const clean = lines.filter((l) => typeof l.variantId === "string" && l.qty > 0).slice(0, 50).map((l) => ({
    variantId: l.variantId, qty: Math.min(50, Math.floor(l.qty)),
    ...(typeof l.bundleId === "string" && typeof l.bundleKey === "string" && BUNDLE_ID_RE.test(l.bundleId) && BUNDLE_KEY_RE.test(l.bundleKey) ? { bundleId: l.bundleId, bundleKey: l.bundleKey } : {}),
  }));
  const json = JSON.stringify(clean);
  const existing = await db.cartSnapshot.findUnique({ where: { userId } });
  if (existing && existing.lines === json) return existing;
  const valuePaise = clean.length ? (await quoteCart(clean)).subtotalPaise : 0;
  const data = { lines: json, valuePaise, changedAt: new Date(), reminder1At: null, reminder2At: null, recoveredAt: null, recoveredOrderId: null };
  return existing
    ? db.cartSnapshot.update({ where: { userId }, data })
    : db.cartSnapshot.create({ data: { ...data, userId, token: crypto.randomBytes(16).toString("hex") } });
}

/** Called after a customer places an order: counts it as recovered if we had reminded them. */
export async function markCartOrdered(userId: string, orderId: string) {
  const snap = await db.cartSnapshot.findUnique({ where: { userId } });
  if (!snap) return;
  await db.cartSnapshot.update({
    where: { userId },
    data: {
      lines: "[]", valuePaise: 0, changedAt: new Date(),
      ...(snap.reminder1At && !snap.recoveredAt ? { recoveredAt: new Date(), recoveredOrderId: orderId } : {}),
    },
  });
}

/** Sends cart reminders on WhatsApp. Run from the scheduled job. */
export async function runCartRecovery(now = new Date()) {
  const s = await getSettings();
  const h = (n: number) => new Date(now.getTime() - n * 3600_000);
  const candidates = await db.cartSnapshot.findMany({
    where: {
      valuePaise: { gt: 0 },
      recoveredAt: null,
      reminder2At: null,
      changedAt: { lt: h(s.cartReminder1Hours) },
      user: { marketingOptOut: false, deletedAt: null },
    },
    include: { user: true },
    take: 500,
  });
  let first = 0, second = 0;
  for (const c of candidates) {
    // Skip carts the customer already bought from since they last changed them.
    const ordered = await db.order.count({ where: { userId: c.userId, createdAt: { gt: c.changedAt }, status: { not: "CANCELLED" } } });
    if (ordered) continue;
    const lines: Line[] = JSON.parse(c.lines);
    const quote = await quoteCart(lines);
    if (!quote.lines.length) continue;
    const names = quote.lines.slice(0, 2).map((l) => l.productName).join(" and ") + (quote.lines.length > 2 ? ` and ${quote.lines.length - 2} more` : "");
    // Tagged so orders from reminders show in Reports → Sales by campaign (same tags for everyone).
    const link = tagLink(`${site()}/cart/restore/${c.token}`, { source: "whatsapp", medium: "cart-reminder", campaign: c.reminder1At ? "reminder-2" : "reminder-1" }, site().replace(/\/$/, ""));
    const stop = `Reply STOP or tap ${site()}/unsubscribe/${c.token} to stop these reminders.`;
    if (!c.reminder1At) {
      await notify("WHATSAPP", c.user.phone, "cart_reminder_1", `You left ${names} in your Nutri Foodzee cart (${rupees(quote.subtotalPaise)}). Finish your order: ${link} ${stop}`);
      await db.cartSnapshot.update({ where: { id: c.id }, data: { reminder1At: now } });
      first++;
    } else if (c.changedAt < h(s.cartReminder2Hours)) {
      const freeShip = quote.subtotalPaise < s.freeShippingAbovePaise ? ` Add ${rupees(s.freeShippingAbovePaise - quote.subtotalPaise)} more for free shipping.` : "";
      await notify("WHATSAPP", c.user.phone, "cart_reminder_2", `Still thinking about ${names}? Your cart is saved and items are in stock.${freeShip} ${link} ${stop}`);
      await db.cartSnapshot.update({ where: { id: c.id }, data: { reminder2At: now } });
      second++;
    }
  }
  return { first, second };
}
