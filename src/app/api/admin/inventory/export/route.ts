import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { toCsv } from "@/lib/core/csv";
import { istDay } from "@/lib/finance/reports";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { logActivity } from "@/lib/core/audit";
import { MOVEMENT_REASON_LABEL, filterQuery, movementInclude, movementsWhere, parseMovementFilters } from "@/app/admin/(panel)/inventory/ledger";
import { recallImpact } from "@/app/admin/(panel)/inventory/recall/recallCore";

const MAX_ROWS = 50_000;
const time = (d: Date) => d.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });

function csvResponse(body: string, name: string) {
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

/**
 * Stock movement ledger as CSV (same filters as Admin → Inventory → Stock movements),
 * or with ?recall=<batchId> the list of customers who received a recalled batch (FSSAI recall record).
 */
export async function GET(req: Request) {
  const staff = await requireStaff("inventory");
  if (!staff || staff.mustChangePassword) return new Response("Not allowed", { status: 403 });
  const url = new URL(req.url);

  const recallId = url.searchParams.get("recall");
  if (recallId) {
    const impact = await recallImpact(recallId);
    if (!impact) return new Response("Batch not found", { status: 404 });
    const b = impact.batch;
    const header = [
      "Product", "Pack", "SKU", "Batch", "Mfg date", "Expiry date", "Recalled on", "Recall reason",
      "Order", "Order date", "Order status", "Customer", "Phone", "City", "Units", "Shipped on", "Delivered on", "AWB", "Group",
    ];
    const groups: [string, typeof impact.received][] = [["Received / shipped", impact.received], ["Not yet shipped", impact.notShipped], ["Other", impact.other]];
    const rows = groups.flatMap(([g, list]) => list.map((o) => [
      b.variant.product.name, b.variant.label, b.variant.sku, b.batchNo, istDay(b.mfgDate), istDay(b.expiryDate),
      b.recalledAt ? istDay(b.recalledAt) : "", b.recallReason ?? "",
      o.number, istDay(o.orderedAt), ORDER_STATUS_LABEL[o.status] ?? o.status, o.name, o.phone, o.city, o.qty,
      o.shippedAt ? istDay(o.shippedAt) : "", o.deliveredAt ? istDay(o.deliveredAt) : "", o.awb ?? "", g,
    ]));
    await logActivity(staff.phone, "inventory", "exported recall report", { target: b.batchNo, targetId: b.id, detail: `${rows.length} orders` });
    return csvResponse(toCsv(header, rows), `nutri-foodzee_recall_${b.batchNo}_${istDay(new Date())}.csv`);
  }

  const f = parseMovementFilters(Object.fromEntries(url.searchParams));
  const rows = await db.stockMovement.findMany({ where: movementsWhere(f), include: movementInclude, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: MAX_ROWS });
  const orderIds = [...new Set(rows.map((m) => m.orderId).filter((x): x is string => !!x))];
  const orders = orderIds.length ? await db.order.findMany({ where: { id: { in: orderIds } }, select: { id: true, number: true } }) : [];
  const orderNo = new Map(orders.map((o) => [o.id, o.number]));
  const header = ["Date", "Time", "Product", "Pack", "SKU", "Batch", "Reason", "Change (units)", "Order", "Note", "By"];
  const data = rows.map((m) => [
    istDay(m.createdAt), time(m.createdAt), m.batch.variant.product.name, m.batch.variant.label, m.batch.variant.sku, m.batch.batchNo,
    MOVEMENT_REASON_LABEL[m.reason] ?? m.reason, m.qty, m.orderId ? orderNo.get(m.orderId) ?? m.orderId : "", m.note ?? "", m.actor,
  ]);
  const qs = filterQuery(f);
  await logActivity(staff.phone, "inventory", "exported stock movements", { detail: `${rows.length} rows${qs ? ` · ${qs}` : ""}` });
  const name = [f.from && `from-${f.from}`, f.to && `to-${f.to}`, f.reason?.toLowerCase()].filter(Boolean).join("_") || istDay(new Date());
  return csvResponse(toCsv(header, data), `nutri-foodzee_stock-movements_${name}.csv`);
}
