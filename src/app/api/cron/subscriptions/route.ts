import { NextResponse } from "next/server";
import { reportError } from "@/lib/core/monitor";
import { db } from "@/lib/core/db";
import { runSubscriptions } from "@/lib/orders/subscriptions";
import { expireStaleOrders } from "@/lib/orders/orders";
import { expirePoints, runBirthdayBonus } from "@/lib/marketing/loyalty";
import { runCartRecovery } from "@/lib/orders/cartRecovery";

/**
 * Scheduled job: renew due subscriptions, send reminders, expire unpaid orders and old points,
 * and send abandoned-cart reminders.
 * Call it every hour from a scheduler (cron, AWS EventBridge, etc.) with the header
 * `x-cron-secret: <CRON_SECRET>`. Without CRON_SECRET it only runs in local development.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  const allowed = secret ? req.headers.get("x-cron-secret") === secret : process.env.NODE_ENV !== "production";
  if (!allowed) return NextResponse.json({ error: "Not allowed" }, { status: 401 });

  try {
    await expireStaleOrders();
    const subs = await runSubscriptions();
    const usersWithExpiring = await db.loyaltyEntry.findMany({
      where: { points: { gt: 0 }, expired: false, expiresAt: { lt: new Date() } },
      select: { userId: true },
      distinct: ["userId"],
    });
    for (const u of usersWithExpiring) await expirePoints(u.userId);
    const carts = await runCartRecovery();
    const birthdays = await runBirthdayBonus();
    return NextResponse.json({ ok: true, subscriptions: subs, pointsExpiredFor: usersWithExpiring.length, cartReminders: carts, birthdayBonuses: birthdays });
  } catch (e) {
    await reportError(e, { where: "cron/subscriptions" });
    return NextResponse.json({ ok: false, error: "Subscription run failed" }, { status: 500 });
  }
}
