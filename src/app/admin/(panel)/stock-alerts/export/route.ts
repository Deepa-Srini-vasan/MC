import { requireStaff } from "@/lib/auth/auth";
import { toCsv } from "@/lib/core/csv";
import { logActivity } from "@/lib/core/audit";
import { stockAlertDemand } from "../data";

export const dynamic = "force-dynamic";

const day = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);

/** Restock demand per pack (no phone numbers), for planning production. */
export async function GET() {
  const staff = await requireStaff("inventory");
  if (!staff || staff.mustChangePassword) return new Response("Not allowed", { status: 403 });
  const rows = await stockAlertDemand();
  const csv = toCsv(
    ["Product", "Pack", "SKU", "Waiting", "Oldest request", "Days waiting", "Sellable stock now", "On sale"],
    rows.map((r) => [r.productName, r.label, r.sku, r.waiting, day(r.oldest), Math.floor((Date.now() - +r.oldest) / 86400000), r.stock, r.isActive ? "Yes" : "No"]),
  );
  await logActivity(staff.phone, "inventory", "exported back-in-stock demand CSV", { detail: `${rows.length} packs` });
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="restock_demand_${day(new Date())}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
