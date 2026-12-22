import { requireStaff } from "@/lib/auth/auth";
import { db } from "@/lib/core/db";
import { toCsv } from "@/lib/core/csv";
import { isImportKind, KIND_INFO, type RowResult } from "@/lib/core/csvImport";

const STATUS: Record<string, string> = { create: "Create", update: "Update", skip: "No change", error: "Error" };

/** Row report for one import: every row with an error or warning, with row numbers matching the spreadsheet. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const job = await db.importJob.findUnique({ where: { id } });
  if (!job || !isImportKind(job.kind)) return new Response("Not found", { status: 404 });
  for (const area of KIND_INFO[job.kind].area) {
    const staff = await requireStaff(area);
    if (!staff || staff.mustChangePassword) return new Response("Not allowed", { status: 403 });
  }
  let rows: RowResult[] = [];
  try {
    rows = (JSON.parse(job.summary) as { rows?: RowResult[] }).rows ?? [];
  } catch {
    /* old or damaged summary */
  }
  const csv = toCsv(
    ["Row", "Result", "SKU / batch", "Item", "Problems", "Warnings", "Changes"],
    rows.map((r) => [r.row, STATUS[r.status] ?? r.status, r.key, r.label, r.errors.join(" | "), r.warnings.join(" | "), r.status === "error" ? "" : r.changes.join(" | ")]),
  );
  const base = job.fileName.replace(/\.[a-z]+$/i, "").replace(/[^\w.-]/g, "_").slice(0, 60);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${base}_report.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
