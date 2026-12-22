import { NextResponse } from "next/server";
import { reportError } from "@/lib/core/monitor";
import { expireStaleOrders } from "@/lib/orders/orders";
import { runPaymentReminders } from "@/lib/payments/paymentRecovery";
import { runCodFollowups } from "@/lib/orders/codConfirm";

/**
 * Scheduled job, every 5 minutes: "finish paying" reminders for unpaid online orders, then expires unpaid
 * orders past the 30-minute hold (which sends the "order not placed" message). See src/lib/payments/paymentRecovery.ts.
 * Also reminds once and then cancels COD orders nobody confirmed (src/lib/orders/codConfirm.ts).
 * Call it with the header `x-cron-secret: <CRON_SECRET>`. Without CRON_SECRET it only runs in local development.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  const allowed = secret ? req.headers.get("x-cron-secret") === secret : process.env.NODE_ENV !== "production";
  if (!allowed) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  try {
    const reminders = await runPaymentReminders();
    await expireStaleOrders();
    const cod = await runCodFollowups();
    return NextResponse.json({ ok: true, reminders, cod });
  } catch (e) {
    await reportError(e, { where: "cron/payments" });
    return NextResponse.json({ ok: false, error: "Payment job failed" }, { status: 500 });
  }
}
