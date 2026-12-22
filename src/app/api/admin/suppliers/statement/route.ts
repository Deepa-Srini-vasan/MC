import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { inr, toCsv } from "@/lib/core/csv";
import { logActivity } from "@/lib/core/audit";
import { istInput, supplierStatement, todayIst } from "@/lib/inventory/purchasing";

/** Supplier statement (bills for goods received, payments, running balance) as CSV. */
export async function GET(req: Request) {
  const staff = await requireStaff("inventory");
  if (!staff || staff.mustChangePassword) return new Response("Not allowed", { status: 403 });
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const s = await db.supplier.findUnique({ where: { id }, select: { id: true, name: true, gstin: true } });
  if (!s) return new Response("Supplier not found", { status: 404 });
  const rows = await supplierStatement(s.id);
  const header = ["Date", "Type", "Reference", "Details", "Bill (₹)", "Paid (₹)", "Balance owed (₹)"];
  const data = rows.map((r) => [istInput(r.date), r.kind === "BILL" ? "Bill" : "Payment", r.ref, r.detail, r.debit ? inr(r.debit) : "", r.credit ? inr(r.credit) : "", inr(r.balance)]);
  await logActivity(staff.phone, "purchasing", "exported supplier statement", { target: s.name, targetId: s.id, detail: `${rows.length} rows` });
  const slug = s.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "supplier";
  return new Response(toCsv(header, data), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="nutri-foodzee_statement_${slug}_${todayIst()}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
