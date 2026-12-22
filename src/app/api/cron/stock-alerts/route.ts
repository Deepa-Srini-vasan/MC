import { NextResponse } from "next/server";
import { reportError } from "@/lib/core/monitor";
import { checkLowStock } from "@/lib/inventory/stockAlerts";
import { notifyBackInStock } from "@/lib/catalog/backInStock";

/**
 * Scheduled job: WhatsApp/email staff about low stock and batches close to expiry.
 * The same alert is not repeated within 24 hours, so it is safe to call hourly.
 * Also sends back-in-stock WhatsApps to shoppers waiting for packs that are on sale again
 * (catches stock released by cancelled orders too).
 * Call it with the header `x-cron-secret: <CRON_SECRET>`. Without CRON_SECRET it only runs in local development.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  const allowed = secret ? req.headers.get("x-cron-secret") === secret : process.env.NODE_ENV !== "production";
  if (!allowed) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  try {
    const result = await checkLowStock();
    const backInStock = await notifyBackInStock().catch((e) => {
      console.error("back-in-stock alerts failed", e);
      return { error: "Back-in-stock alerts failed" };
    });
    return NextResponse.json({ ok: true, ...result, backInStock });
  } catch (e) {
    await reportError(e, { where: "cron/stock-alerts" });
    return NextResponse.json({ ok: false, error: "Stock alert check failed" }, { status: 500 });
  }
}
