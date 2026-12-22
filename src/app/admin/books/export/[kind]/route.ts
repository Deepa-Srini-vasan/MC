import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { buildReport, isReportKind, periodFrom, tableSheet } from "@/lib/finance/booksReports";
import { xlsx, xlsxResponse } from "@/lib/core/xlsxWrite";

export const dynamic = "force-dynamic";

/** Excel download of an accounts report (same table as on screen, amounts in rupees). */
export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const staff = await requireStaff("books");
  if (!staff || staff.mustChangePassword) return new Response("Not allowed", { status: 403 });
  const { kind } = await params;
  if (!isReportKind(kind)) return new Response("Not found", { status: 404 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const [t, p] = await Promise.all([buildReport(kind, sp), periodFrom(sp)]);
  await logActivity(staff.phone, "books", `downloaded ${t.title} (Excel)`, { detail: `${p.from} to ${p.to}` });
  return xlsxResponse(xlsx([tableSheet(t)]), `${kind}_${p.from}_${p.to}.xlsx`);
}
