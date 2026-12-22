import { NextResponse } from "next/server";
import { confirmCashfreeOrder } from "@/lib/payments/cashfree";
import { siteUrl } from "@/lib/core/site";

/**
 * Where Cashfree sends the customer back after paying (or giving up). Checks the payment with Cashfree
 * (never trusts the link itself) and opens the order page, or the pay page again if it wasn't paid.
 */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("order_id") ?? "";
  const r = await confirmCashfreeOrder(id);
  const to = r.ok ? `/order/${r.number}` : r.number ? `/pay/${r.number}?retry=${r.reason}` : "/account";
  return NextResponse.redirect(new URL(to, siteUrl()), { status: 303 });
}
