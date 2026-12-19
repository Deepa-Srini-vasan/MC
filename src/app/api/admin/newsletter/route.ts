import { requireStaff } from "@/lib/auth";
import { toCsv } from "@/lib/csv";
import { logActivity } from "@/lib/audit";
import { db } from "@/lib/db";
import { newsletterUnsubscribeUrl } from "@/lib/newsletter";

export const dynamic = "force-dynamic";
const day = (d: Date | null) => (d ? new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10) : "");

/** Confirmed newsletter addresses with their own unsubscribe link, for the mailing tool (QA-093). */
export async function GET() {
  const staff = await requireStaff("customers");
  if (!staff || staff.mustChangePassword) return new Response("Not allowed", { status: 403 });
  const rows = await db.newsletterSubscriber.findMany({ where: { confirmedAt: { not: null }, unsubscribedAt: null }, orderBy: { confirmedAt: "asc" } });
  const csv = toCsv(["Email", "Language", "Signed up", "Confirmed", "Unsubscribe link"], rows.map((r) => [r.email, r.language, day(r.createdAt), day(r.confirmedAt), newsletterUnsubscribeUrl(r.token)]));
  await logActivity(staff.phone, "customers", "exported newsletter list", { detail: `${rows.length} confirmed addresses` });
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="newsletter_${day(new Date())}.csv"`, "Cache-Control": "no-store" } });
}
