import crypto from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { notify } from "@/lib/messaging/notify";
import { currentTier, refreshTierAndNotify, tierEarnPct, TIER_LABEL } from "@/lib/marketing/loyaltyTiers";

type Tx = Prisma.TransactionClient | typeof db;

/** Points balance (1 point = ₹1). */
export async function pointsBalance(userId: string, tx: Tx = db) {
  const r = await tx.loyaltyEntry.aggregate({ where: { userId }, _sum: { points: true } });
  return Math.max(0, r._sum.points ?? 0);
}

/**
 * Expires points that passed their expiry date. Spending uses the oldest points first,
 * so only the unspent part of an expired credit is removed.
 */
export async function expirePoints(userId: string) {
  const entries = await db.loyaltyEntry.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
  let pool = entries.filter((e) => e.points < 0).reduce((s, e) => s - e.points, 0);
  const now = new Date();
  for (const c of entries.filter((e) => e.points > 0)) {
    const used = Math.min(c.points, pool);
    pool -= used;
    const remaining = c.points - used;
    if (c.expiresAt && c.expiresAt < now && !c.expired) {
      await db.$transaction([
        db.loyaltyEntry.update({ where: { id: c.id }, data: { expired: true } }),
        ...(remaining > 0
          ? [db.loyaltyEntry.create({ data: { userId, points: -remaining, type: "EXPIRE", note: `Points from ${c.createdAt.toLocaleDateString("en-IN")} expired` } })]
          : []),
      ]);
    }
  }
}

/** Points expiring in the next 30 days, for the account page. */
export async function pointsExpiringSoon(userId: string) {
  const entries = await db.loyaltyEntry.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
  let pool = entries.filter((e) => e.points < 0).reduce((s, e) => s - e.points, 0);
  const soon = new Date(Date.now() + 30 * 86400000);
  let expiring = 0;
  let firstDate: Date | null = null;
  for (const c of entries.filter((e) => e.points > 0)) {
    const used = Math.min(c.points, pool);
    pool -= used;
    if (c.expiresAt && !c.expired && c.expiresAt < soon && c.points - used > 0) {
      expiring += c.points - used;
      firstDate ??= c.expiresAt;
    }
  }
  return { points: expiring, from: firstDate };
}

export async function awardPoints(userId: string, points: number, type: string, note: string, orderId?: string) {
  if (points <= 0) return;
  const s = await getSettings();
  await db.loyaltyEntry.create({
    data: { userId, points, type, note, orderId: orderId ?? null, expiresAt: new Date(Date.now() + s.pointsExpiryDays * 86400000) },
  });
}

/** Called after every order status change. Safe to call more than once. */
export async function loyaltyOnStatus(order: { id: string; number: string; userId: string; channel: string; subtotalPaise: number; discountPaise: number; pointsValuePaise: number; pointsRedeemed: number; referrerId: string | null }, to: string) {
  if (order.channel !== "RETAIL") return;
  const s = await getSettings();
  const has = (type: string) => db.loyaltyEntry.findFirst({ where: { orderId: order.id, type } });

  if (to === "DELIVERED") {
    if (!(await has("EARN"))) {
      const paidGoods = order.subtotalPaise - order.discountPaise - order.pointsValuePaise;
      // Silver, Gold and Platinum members earn more (tier at the time of delivery, before this order counts).
      const tier = await currentTier(order.userId);
      const tierPct = tierEarnPct(tier, s);
      const pts = Math.floor((paidGoods / 100) * (s.loyaltyEarnPct / 100) * (tierPct / 100));
      await awardPoints(order.userId, pts, "EARN", `Earned on order ${order.number}${tierPct > 100 ? ` (${TIER_LABEL[tier]} ${tierPct / 100}×)` : ""}`, order.id);
      if (pts > 0) await notifyUser(order.userId, "points_earned", `You earned ${pts} Club points on order ${order.number}. Use them on your next order.`);
    }
    // Review requests are sent a few days after delivery by the follow-ups job (src/lib/orders/followups.ts),
    // which respects marketing opt-out and the "reviewRequestDays" setting.
    // This order now counts towards the customer's tier.
    await refreshTierAndNotify(order.userId);
    if (order.referrerId && !(await has("REFERRAL"))) {
      await awardPoints(order.referrerId, s.referrerRewardPoints, "REFERRAL", `Your friend's first order ${order.number} was delivered`, order.id);
      await notifyUser(order.referrerId, "referral_reward", `Your friend just got their first Nutri Foodzee order. ${s.referrerRewardPoints} points added to your account!`);
    }
  }
  if (to === "CANCELLED" && order.pointsRedeemed > 0 && !(await has("REVERSAL"))) {
    await awardPoints(order.userId, order.pointsRedeemed, "REVERSAL", `Points returned from cancelled order ${order.number}`, order.id);
  }
  if (to === "REFUNDED") {
    const earned = await has("EARN");
    // Whatever wasn't already taken back by item returns (reversePointsForReturn).
    const left = earned ? earned.points - (await earnedPointsReversed(order.id)) : 0;
    if (earned && left > 0) {
      await db.loyaltyEntry.create({ data: { userId: order.userId, points: -left, type: "REVERSAL", orderId: order.id, note: `Points from refunded order ${order.number} removed` } });
    }
  }
  // A refunded order no longer counts towards the tier. (Partial refunds on returns are picked up
  // by the nightly tier job.)
  if (to === "REFUNDED") await refreshTierAndNotify(order.userId);
}

/** Earned points already taken back on an order (negative REVERSAL entries). */
async function earnedPointsReversed(orderId: string) {
  const r = await db.loyaltyEntry.aggregate({ where: { orderId, type: "REVERSAL", points: { lt: 0 } }, _sum: { points: true } });
  return -(r._sum.points ?? 0);
}

/**
 * Items returned and refunded: take back the points earned on them, in proportion to their value
 * (never more than were earned on the order). Returns the points removed.
 */
export async function reversePointsForReturn(order: { id: string; number: string; userId: string; subtotalPaise: number; discountPaise: number; pointsValuePaise: number }, returnedGoodsPaise: number, returnNumber: string) {
  const earned = await db.loyaltyEntry.findFirst({ where: { orderId: order.id, type: "EARN" } });
  if (!earned || earned.points <= 0 || returnedGoodsPaise <= 0) return 0;
  const paidGoods = order.subtotalPaise - order.discountPaise - order.pointsValuePaise;
  if (paidGoods <= 0) return 0;
  const want = Math.floor(earned.points * Math.min(1, returnedGoodsPaise / order.subtotalPaise));
  const pts = Math.min(want, earned.points - (await earnedPointsReversed(order.id)));
  if (pts <= 0) return 0;
  await db.loyaltyEntry.create({ data: { userId: order.userId, points: -pts, type: "REVERSAL", orderId: order.id, note: `Points earned on items returned in ${returnNumber} removed` } });
  return pts;
}

async function notifyUser(userId: string, template: string, body: string) {
  const u = await db.user.findUnique({ where: { id: userId } });
  if (u) await notify("WHATSAPP", u.phone, template, body);
}

/** Each customer's shareable referral code, created on first use. */
export async function ensureReferralCode(userId: string) {
  const u = await db.user.findUniqueOrThrow({ where: { id: userId } });
  if (u.referralCode) return u.referralCode;
  const base = (u.name ?? "CLUB").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 6) || "CLUB";
  for (let i = 0; i < 10; i++) {
    const code = base + crypto.randomInt(100, 1000);
    const taken = await db.user.findUnique({ where: { referralCode: code } }) ?? await db.coupon.findUnique({ where: { code } });
    if (!taken) {
      await db.user.update({ where: { id: userId }, data: { referralCode: code } });
      return code;
    }
  }
  throw new Error("Could not create a referral code");
}

/** Checks a referral code for a customer's first order. Returns the referrer or an error message. */
export async function checkReferral(code: string, userId: string | null | undefined) {
  const referrer = await db.user.findUnique({ where: { referralCode: code.trim().toUpperCase() } });
  if (!referrer) return null; // not a referral code
  if (!userId) return { error: "Log in to use a referral code" } as const;
  if (referrer.id === userId) return { error: "You can't use your own referral code" } as const;
  const previous = await db.order.count({ where: { userId, status: { notIn: ["CANCELLED", "PENDING_PAYMENT"] } } });
  if (previous > 0) return { error: "Referral codes work on your first order only" } as const;
  return { referrerId: referrer.id, code: referrer.referralCode! } as const;
}

/**
 * Birthday bonus: gives customers points on their birthday (Indian date), once a year.
 * Run daily from the scheduled job.
 */
export async function runBirthdayBonus(now = new Date()) {
  const s = await getSettings();
  if (s.birthdayPoints <= 0) return 0;
  const ist = new Date(now.getTime() + 330 * 60_000);
  const [year, month, day] = [ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()];
  const people = await db.user.findMany({
    where: { role: "CUSTOMER", deletedAt: null, birthday: { not: null }, OR: [{ birthdayBonusYear: null }, { birthdayBonusYear: { lt: year } }] },
    select: { id: true, phone: true, name: true, birthday: true, marketingOptOut: true },
  });
  let given = 0;
  for (const p of people) {
    const b = new Date(p.birthday!.getTime() + 330 * 60_000);
    // 29 February birthdays are celebrated on 28 February in other years.
    const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const bm = b.getUTCMonth();
    let bd = b.getUTCDate();
    if (bm === 1 && bd === 29 && !leap(year)) bd = 28;
    if (bm !== month || bd !== day) continue;
    const claimed = await db.user.updateMany({ where: { id: p.id, OR: [{ birthdayBonusYear: null }, { birthdayBonusYear: { lt: year } }] }, data: { birthdayBonusYear: year } });
    if (claimed.count !== 1) continue; // another run already gave it
    await awardPoints(p.id, s.birthdayPoints, "BIRTHDAY", `Happy birthday from Nutri Foodzee!`);
    if (!p.marketingOptOut) await notify("WHATSAPP", p.phone, "birthday_bonus", `Happy birthday${p.name ? `, ${p.name.split(" ")[0]}` : ""}! 🎂 We've added ${s.birthdayPoints} Club points to your account.`);
    given++;
  }
  return given;
}
