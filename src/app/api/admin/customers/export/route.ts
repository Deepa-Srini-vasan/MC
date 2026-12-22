import { requireStaff } from "@/lib/auth/auth";
import { toCsv, inr } from "@/lib/core/csv";
import { logActivity } from "@/lib/core/audit";
import { DIET_PREFS } from "@/lib/auth/profile";
import { findCustomers, readCustomerQuery, CUSTOMER_FILTERS } from "@/app/admin/(panel)/customers/query";

export const dynamic = "force-dynamic";

const day = (d: Date | null) => (d ? new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10) : "");

export async function GET(req: Request) {
  const staff = await requireStaff("customers");
  if (!staff || staff.mustChangePassword) return new Response("Not allowed", { status: 403 });
  const query = readCustomerQuery(Object.fromEntries(new URL(req.url).searchParams));
  const rows = await findCustomers(query);

  const csv = toCsv(
    ["Name", "Phone", "Email", "Joined", "Orders", "Lifetime value (₹)", "Average order (₹)", "Last order", "Points", "Language", "Diet preferences", "Referral code", "Marketing opt-out", "Blocked", "Block reason"],
    rows.map((r) => [
      r.name, r.phone, r.email, day(r.createdAt), r.orders, inr(r.ltvPaise), r.orders ? inr(Math.round(r.ltvPaise / r.orders)) : 0, day(r.lastOrderAt), r.points,
      r.language, r.dietPrefs.split(",").filter(Boolean).map((k) => DIET_PREFS[k as keyof typeof DIET_PREFS] ?? k).join("; "),
      r.referralCode, r.marketingOptOut ? "Yes" : "No", r.blocked ? "Yes" : "No", r.blockedReason,
    ]),
  );
  await logActivity(staff.phone, "customers", "exported customers CSV", {
    detail: `${rows.length} rows · ${CUSTOMER_FILTERS[query.filter]}${query.q ? ` · search "${query.q}"` : ""}`,
  });
  const stamp = day(new Date());
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="customers_${query.filter}_${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
