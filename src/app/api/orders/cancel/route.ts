import { redirectTo } from "@/lib/core/http";

/**
 * Old one-click cancel form target. Cancelling now asks for a reason (and a refund choice for paid
 * orders) on /order/[number]/cancel, which applies the rules in src/lib/orders/orderSelfService.ts.
 */
export async function POST(req: Request) {
  const fd = await req.formData();
  const number = String(fd.get("number") ?? "").slice(0, 40);
  return redirectTo(number ? `/order/${encodeURIComponent(number)}/cancel` : "/account");
}
