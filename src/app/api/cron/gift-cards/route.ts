import { NextResponse } from "next/server";
import { reportError } from "@/lib/core/monitor";
import { runGiftCardJobs } from "@/lib/payments/giftCards";

/**
 * Scheduled job (every 15–60 minutes): sends gift cards scheduled for later whose date has come,
 * expires unredeemed cards past their expiry date, and closes unpaid purchases older than a day.
 * Wallet balances never expire.
 * Call it with the header `x-cron-secret: <CRON_SECRET>`. Without CRON_SECRET it only runs in local development.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  const allowed = secret ? req.headers.get("x-cron-secret") === secret : process.env.NODE_ENV !== "production";
  if (!allowed) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  try {
    const result = await runGiftCardJobs();
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    await reportError(e, { where: "cron/gift-cards" });
    return NextResponse.json({ ok: false, error: "Gift card job failed" }, { status: 500 });
  }
}
