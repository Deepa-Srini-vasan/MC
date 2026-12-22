import { db } from "@/lib/core/db";
import { apiAuth, apiError, apiJson } from "@/lib/auth/apiKeys";
import { orderInclude, orderPayload } from "@/lib/auth/apiV1";

export const dynamic = "force-dynamic";

/** GET /api/v1/orders/NFZ-100001 (scope orders:read). */
export async function GET(req: Request, { params }: { params: Promise<{ number: string }> }) {
  const a = await apiAuth(req, "orders:read");
  if ("error" in a) return a.error;
  const number = decodeURIComponent((await params).number).slice(0, 40).toUpperCase();
  const o = await db.order.findUnique({ where: { number }, include: orderInclude });
  if (!o) return apiError(404, "not_found", "No order with that number.");
  return apiJson({ data: orderPayload(o) });
}
