import Link from "next/link";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { COLUMNS, IMPORT_KINDS, isImportKind, KIND_INFO, MAX_ROWS, type ImportKind, type ImportSummary } from "@/lib/core/csvImport";
import { pageGuard } from "../guard";
import { Icon } from "../icons";
import { ImportWizard, type KindView } from "./ImportWizard";

export const metadata = { title: "Import from CSV" };

const fmt = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const STATUS_PILL: Record<string, string> = {
  PREVIEWED: "bg-leaf-100 text-leaf-800",
  APPLIED: "bg-emerald-50 text-emerald-800",
  FAILED: "bg-red-50 text-red-800",
};
const STATUS_LABEL: Record<string, string> = { PREVIEWED: "Checked, not applied", APPLIED: "Applied", FAILED: "Failed" };

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  await pageGuard("products");
  const sp = await searchParams;
  const canStock = !!(await requireStaff("inventory"));
  const canCustomers = !!(await requireStaff("customers"));
  const allowed = IMPORT_KINDS.filter((k) => (k !== "STOCK" || canStock) && ((k !== "CUSTOMERS" && k !== "ORDERS") || canCustomers));
  const want = (sp.kind ?? "").toUpperCase();
  const initial: ImportKind = isImportKind(want) && allowed.includes(want) ? want : "PRODUCTS";

  const jobs = await db.importJob.findMany({ where: { kind: { in: [...allowed] } }, orderBy: { createdAt: "desc" }, take: 25 });
  const phones = [...new Set(jobs.map((j) => j.createdBy))];
  const people = new Map((await db.user.findMany({ where: { phone: { in: phones } }, select: { phone: true, name: true } })).map((p) => [p.phone, p.name]));

  const kinds: KindView[] = allowed.map((k) => ({
    kind: k,
    title: KIND_INFO[k].title,
    blurb: KIND_INFO[k].blurb,
    columns: COLUMNS[k].map((c) => ({ label: c.label, help: c.help, required: c.required, clearable: !!c.clearable })),
  }));

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="page-title">Import from CSV</h1>
          <p className="max-w-2xl text-sm text-ink-soft">
            Add or update products, prices and stock from a spreadsheet. Nothing changes until you check the preview and press Apply.
            Up to {MAX_ROWS.toLocaleString("en-IN")} rows or 2 MB per file. Existing items are never deleted.
          </p>
        </div>
        <nav aria-label="Related" className="flex flex-wrap gap-2">
          <Link href="/admin/products" className="btn-ghost">Products</Link>
          {canStock && <Link href="/admin/inventory" className="btn-ghost">Inventory</Link>}
        </nav>
      </div>

      <ImportWizard kinds={kinds} initial={initial} />

      <section className="card overflow-hidden" aria-labelledby="hist-h">
        <div className="flex items-center gap-3 border-b border-line px-5 py-4">
          <span className="clay h-9 w-9 bg-leaf-100 text-leaf-700"><Icon name="clock" className="h-5 w-5" /></span>
          <h2 id="hist-h" className="text-lg">Recent imports</h2>
        </div>
        {jobs.length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-soft">No imports yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <caption className="sr-only">Recent CSV imports</caption>
              <thead className="border-b border-line text-left text-xs uppercase">
                <tr><th className="px-5 py-3">When</th><th>Type</th><th>File</th><th>By</th><th>Result</th><th className="px-5 text-right">Report</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {jobs.map((j) => {
                  let s: { preview?: ImportSummary; applied?: ImportSummary; rows?: unknown[] } = {};
                  try { s = JSON.parse(j.summary); } catch { /* ignore */ }
                  const c = s.applied ?? s.preview;
                  return (
                    <tr key={j.id}>
                      <td className="whitespace-nowrap px-5 py-3 tnum">{fmt.format(j.appliedAt ?? j.createdAt)}</td>
                      <td>{isImportKind(j.kind) ? KIND_INFO[j.kind].title : j.kind}</td>
                      <td className="max-w-[220px] truncate" title={j.fileName}>{j.fileName}</td>
                      <td>{people.get(j.createdBy) || j.createdBy}</td>
                      <td>
                        <span className={`pill mr-2 ${STATUS_PILL[j.status] ?? "bg-line text-ink-soft"}`}>{STATUS_LABEL[j.status] ?? j.status}</span>
                        {c && (
                          <span className="tnum text-xs text-ink-soft">
                            {c.total} rows · {c.create} new · {c.update} updated{c.error ? ` · ${c.error} ${j.status === "APPLIED" ? "skipped (errors)" : "with errors"}` : ""}
                          </span>
                        )}
                      </td>
                      <td className="px-5 text-right">
                        {s.rows && s.rows.length > 0 ? (
                          <a href={`/api/admin/import/report/${j.id}`} className="font-semibold text-leaf-700 underline" download>
                            Errors & warnings CSV<span className="sr-only"> for {j.fileName}</span>
                          </a>
                        ) : <span className="text-xs text-ink-faint">No problems</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
