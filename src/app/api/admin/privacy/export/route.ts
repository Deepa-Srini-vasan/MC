import { requireStaff } from "@/lib/auth/auth";
import { db } from "@/lib/core/db";
import { logActivity } from "@/lib/core/audit";
import { buildExport, logExport } from "@/lib/core/privacy";

export const dynamic = "force-dynamic";

/**
 * Admin: download a customer's data (for a request received by phone or email, after checking who is asking).
 * POST with the customer id in the form body, never in the URL. Logged as a DataRequest and in the activity log.
 */
export async function POST(req: Request) {
  const staff = await requireStaff("customers");
  if (!staff || staff.mustChangePassword || staff.role !== "ADMIN") return new Response("Not allowed", { status: 403 });
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))) return new Response("Not allowed", { status: 403 });
  const fd = await req.formData();
  const id = String(fd.get("userId") ?? "");
  const user = id ? await db.user.findUnique({ where: { id }, select: { id: true, role: true, deletedAt: true } }) : null;
  if (!user || user.role !== "CUSTOMER") return new Response("Customer not found", { status: 404 });
  const data = await buildExport(user.id);
  const r = await logExport(user.id, { source: "STAFF", actor: staff.phone });
  await logActivity(staff.phone, "customers", "downloaded customer data (privacy)", { target: r.number, targetId: user.id });
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="customer-data-${r.number}.json"`,
      "Cache-Control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
