import { db } from "@/lib/core/db";
import { getSettings, type StoreSettings } from "@/lib/core/settings";
import { notify } from "@/lib/messaging/notify";

/**
 * Loyalty tiers, earned from the last 12 months of delivered (retail) spend.
 * Thresholds and benefits come from Settings so the business can tune them.
 */
export const TIERS = ["MEMBER", "SILVER", "GOLD", "PLATINUM"] as const;
export type Tier = (typeof TIERS)[number];

export const TIER_LABEL: Record<Tier, string> = { MEMBER: "Member", SILVER: "Silver", GOLD: "Gold", PLATINUM: "Platinum" };

export const isTier = (t: string): t is Tier => (TIERS as readonly string[]).includes(t);

/** Spend (paise) needed to reach each tier. */
export function tierThresholds(s: StoreSettings): Record<Tier, number> {
  return { MEMBER: 0, SILVER: s.tierSilverPaise, GOLD: s.tierGoldPaise, PLATINUM: s.tierPlatinumPaise };
}

export function tierForSpend(spendPaise: number, s: StoreSettings): Tier {
  const t = tierThresholds(s);
  if (spendPaise >= t.PLATINUM) return "PLATINUM";
  if (spendPaise >= t.GOLD) return "GOLD";
  if (spendPaise >= t.SILVER) return "SILVER";
  return "MEMBER";
}

/** Points-earn multiplier as a percent of the normal rate (100 = normal). */
export function tierEarnPct(tier: string, s: StoreSettings) {
  return tier === "PLATINUM" ? s.tierPlatinumEarnPct : tier === "GOLD" ? s.tierGoldEarnPct : tier === "SILVER" ? s.tierSilverEarnPct : 100;
}

/**
 * Free-shipping threshold for a tier (paise). Platinum always ships free (0); Gold uses its own
 * lower threshold when set; everyone else uses the store's normal free-shipping value.
 */
export function tierFreeShippingAbove(tier: string, s: StoreSettings) {
  if (tier === "PLATINUM") return 0;
  if (tier === "GOLD" && s.tierGoldFreeShipPaise > 0) return Math.min(s.tierGoldFreeShipPaise, s.freeShippingAbovePaise);
  return s.freeShippingAbovePaise;
}

/** Plain-English benefits for the account page and tier-up messages. */
export function tierBenefits(tier: Tier, s: StoreSettings): string[] {
  const out: string[] = [];
  const earn = tierEarnPct(tier, s);
  if (earn > 100) out.push(`${earn / 100}× points on every order`);
  const ship = tierFreeShippingAbove(tier, s);
  if (ship === 0) out.push("Free delivery on every order");
  else if (ship < s.freeShippingAbovePaise) out.push(`Free delivery above ₹${Math.round(ship / 100)}`);
  if (tier !== "MEMBER") out.push("Early access to tier-only offers");
  return out;
}

/** Delivered retail spend in the last 365 days (refunds subtracted). */
export async function rollingSpendPaise(userId: string) {
  const since = new Date(Date.now() - 365 * 86400000);
  const r = await db.order.aggregate({
    where: { userId, channel: "RETAIL", status: { in: ["DELIVERED", "RETURN_REQUESTED"] }, createdAt: { gte: since } },
    _sum: { totalPaise: true, refundedPaise: true },
  });
  return Math.max(0, (r._sum.totalPaise ?? 0) - (r._sum.refundedPaise ?? 0));
}

/** The customer's tier right now (reads the stored value; recalculation is done by refreshTier). */
export async function currentTier(userId: string | null | undefined): Promise<Tier> {
  if (!userId) return "MEMBER";
  const u = await db.user.findUnique({ where: { id: userId }, select: { loyaltyTier: true } });
  return u && isTier(u.loyaltyTier) ? u.loyaltyTier : "MEMBER";
}

/** Recalculates and stores the tier. Returns the old and new tier so callers can congratulate on a move up. */
export async function refreshTier(userId: string) {
  const s = await getSettings();
  const [u, spend] = await Promise.all([
    db.user.findUnique({ where: { id: userId }, select: { loyaltyTier: true } }),
    rollingSpendPaise(userId),
  ]);
  const before: Tier = u && isTier(u.loyaltyTier) ? u.loyaltyTier : "MEMBER";
  const after = tierForSpend(spend, s);
  if (after !== before) await db.user.update({ where: { id: userId }, data: { loyaltyTier: after, tierUpdatedAt: new Date() } });
  return { before, after, spendPaise: spend };
}

/* ---------- Added for tier messages, progress and bulk refresh ---------- */

/** Statuses whose order value counts towards a tier (same as rollingSpendPaise). */
const TIER_STATUSES = ["DELIVERED", "RETURN_REQUESTED"];

/** The tier above this one, or null at the top. */
export function nextTier(tier: Tier): Tier | null {
  const i = TIERS.indexOf(tier);
  return i >= 0 && i < TIERS.length - 1 ? TIERS[i + 1] : null;
}

/**
 * Recalculates the tier and, on a move up, WhatsApps the customer their new benefits.
 * No message on a move down. Never throws (a failed message must not break an order update).
 */
export async function refreshTierAndNotify(userId: string) {
  try {
    const r = await refreshTier(userId);
    if (TIERS.indexOf(r.after) > TIERS.indexOf(r.before)) {
      const [s, u] = await Promise.all([getSettings(), db.user.findUnique({ where: { id: userId }, select: { phone: true, name: true, role: true } })]);
      if (u && u.role === "CUSTOMER") {
        const perks = tierBenefits(r.after, s);
        const first = u.name?.split(" ")[0];
        await notify(
          "WHATSAPP",
          u.phone,
          "tier_upgrade",
          [`Congratulations${first ? `, ${first}` : ""}! 🎉 You're now a ${TIER_LABEL[r.after]} member of Nutri Foodzee.`, ...(perks.length ? ["", "Your benefits:", ...perks.map((p) => `• ${p}`)] : []), "", "Thank you for choosing millets with us!"].join("\n"),
        );
      }
    }
    return r;
  } catch (e) {
    console.error("tier refresh failed", e);
    return null;
  }
}

/** 12-month delivered retail spend for many customers at once (refunds subtracted). */
export async function rollingSpendByUser(userIds?: string[]) {
  const since = new Date(Date.now() - 365 * 86400000);
  const rows = await db.order.groupBy({
    by: ["userId"],
    where: { channel: "RETAIL", status: { in: TIER_STATUSES }, createdAt: { gte: since }, ...(userIds ? { userId: { in: userIds } } : {}) },
    _sum: { totalPaise: true, refundedPaise: true },
  });
  return new Map(rows.map((r) => [r.userId, Math.max(0, (r._sum.totalPaise ?? 0) - (r._sum.refundedPaise ?? 0))]));
}

/**
 * What the customer needs for the next tier. `byDate` is when their oldest counted order stops
 * counting (spend before then to keep today's total working for them); null when nothing counts yet.
 */
export async function tierProgress(userId: string, s: StoreSettings) {
  const since = new Date(Date.now() - 365 * 86400000);
  const [tier, spend, oldest] = await Promise.all([
    currentTier(userId),
    rollingSpendPaise(userId),
    db.order.findFirst({ where: { userId, channel: "RETAIL", status: { in: TIER_STATUSES }, createdAt: { gte: since } }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
  ]);
  const thresholds = tierThresholds(s);
  const next = nextTier(tier);
  const target = next ? thresholds[next] : null;
  const from = thresholds[tier];
  const needPaise = target !== null ? Math.max(0, target - spend) : 0;
  const pct = target !== null ? Math.min(100, Math.round(((spend - from) / Math.max(1, target - from)) * 100)) : 100;
  const byDate = new Date((oldest ? oldest.createdAt.getTime() : Date.now()) + 365 * 86400000);
  // To keep the current tier: the spend that must stay inside the 12-month window.
  const keepGapPaise = tier !== "MEMBER" ? Math.max(0, from - spend) : 0;
  return { tier, spendPaise: spend, next, needPaise, pct: Math.max(0, pct), byDate, hasSpend: !!oldest, keepGapPaise };
}

/**
 * Recalculates every customer with an order in the last 13 months, plus anyone still above Member
 * (so tiers drop as old spend ages out). Messages only on a move up.
 */
export async function refreshAllTiers({ silent = false } = {}) {
  const since = new Date(Date.now() - 395 * 86400000);
  const [recent, ranked] = await Promise.all([
    db.order.findMany({ where: { createdAt: { gte: since }, user: { role: "CUSTOMER" } }, select: { userId: true }, distinct: ["userId"] }),
    db.user.findMany({ where: { role: "CUSTOMER", loyaltyTier: { not: "MEMBER" } }, select: { id: true } }),
  ]);
  const ids = [...new Set([...recent.map((r) => r.userId), ...ranked.map((u) => u.id)])];
  let up = 0;
  let down = 0;
  for (const id of ids) {
    const r = silent ? await refreshTier(id).catch(() => null) : await refreshTierAndNotify(id);
    if (!r) continue;
    const d = TIERS.indexOf(r.after) - TIERS.indexOf(r.before);
    if (d > 0) up++;
    if (d < 0) down++;
  }
  return { checked: ids.length, up, down };
}
