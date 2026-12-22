import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { apiAuth, apiError, apiJson, decodeCursor, encodeCursor, pageSize } from "@/lib/auth/apiKeys";
import { orderInclude, orderPayload } from "@/lib/auth/apiV1";

export const dynamic = "force-dynamic";

const STATUSES = ["PENDING_PAYMENT", "COD_CONFIRM", "CONFIRMED", "PACKED", "SHIPPED", "DELIVERED", "CANCELLED", "RTO", "RETURN_REQUESTED", "REFUNDED"];

const date = (v: string | null) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(+d) ? undefined : d;
};

/**
 * GET /api/v1/orders (scope orders:read), oldest first.
 * ?created_after=ISO  ?changed_after=ISO (any status change or note since)  ?status=SHIPPED  ?limit=1–100  ?cursor=…
 * Pending online payments are left out unless asked for by status.
 */
export async function GET(req: Request) {
  const a = await apiAuth(req, "orders:read");
  if ("error" in a) return a.error;
  const q = new URL(req.url).searchParams;
  const createdAfter = date(q.get("created_after"));
  const changedAfter = date(q.get("changed_after"));
  if (createdAfter === undefined || changedAfter === undefined) return apiError(400, "bad_date", "Dates must be ISO 8601, e.g. 2026-12-01T00:00:00Z.");
  const status = q.get("status");
  if (status && !STATUSES.includes(status)) return apiError(400, "bad_status", `status must be one of ${STATUSES.join(", ")}.`);
  const cursorRaw = q.get("cursor");
  const cursor = decodeCursor(cursorRaw);
  if (cursorRaw && !cursor) return apiError(400, "bad_cursor", "That cursor isn't valid. Start again without it.");
  const limit = pageSize(q.get("limit"));

  const where: Prisma.OrderWhereInput = {
    AND: [
      status ? { status } : { status: { not: "PENDING_PAYMENT" } },
      createdAfter ? { createdAt: { gt: createdAfter } } : {},
      changedAfter ? { events: { some: { createdAt: { gt: changedAfter } } } } : {},
      cursor ? { OR: [{ createdAt: { gt: cursor.at } }, { createdAt: cursor.at, id: { gt: cursor.id } }] } : {},
    ],
  };
  const rows = await db.order.findMany({ where, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: limit + 1, include: orderInclude });
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return apiJson({ data: page.map(orderPayload), next_cursor: rows.length > limit && last ? encodeCursor(last.createdAt, last.id) : null });
}
