"use server";

import fs from "node:fs/promises";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { needsApproval } from "@/lib/catalog/productApproval";
import { logActivity } from "@/lib/core/audit";
import {
  apply, CsvError, ImportBlocked, isImportKind, KIND_INFO, MAX_BYTES, parseCsv, preview,
  type ImportKind, type ImportLinks, type ImportSummary, type RowResult,
} from "@/lib/core/csvImport";

/**
 * CSV import actions (Admin → Import from CSV).
 *
 * Storage: the uploaded file's text is kept only between "Check file" and "Apply", in
 * UPLOAD_DIR/imports/<ImportJob id>.csv (default ./uploads/imports — never under public/ and
 * not served by any route). It is deleted after apply, and any file older than 24 hours is
 * removed whenever someone previews or applies. Apply re-reads and re-checks that file on
 * the server; nothing parsed in the browser is trusted.
 *
 * Apply is all-or-nothing per file: one database transaction for the whole file.
 */

const DIR = path.resolve(process.env.UPLOAD_DIR || "uploads", "imports");
const TTL_MS = 24 * 3600 * 1000;
const SHOW_ROWS = 200;

export type PreviewState = {
  error?: string;
  jobId?: string;
  kind?: ImportKind;
  fileName?: string;
  summary?: ImportSummary;
  rows?: RowResult[]; // first 200 rows
  errorRows?: RowResult[]; // up to 200 rows with errors (for "errors only")
  notes?: string[];
  at?: number;
};

export type ApplyState = {
  error?: string;
  ok?: boolean;
  summary?: ImportSummary;
  applied?: number;
  skippedErrors?: number;
  products?: ImportLinks["products"];
  kind?: ImportKind;
  errorRows?: RowResult[];
};

class UserError extends Error {}

async function guard(kind: ImportKind) {
  const u = await requireStaff("products");
  if (!u) throw new UserError("You don't have access to product imports.");
  if (u.mustChangePassword) throw new UserError("Set your own password first.");
  if ((kind === "PRODUCTS" || kind === "PRICES") && (await needsApproval(u))) throw new UserError("Product approval is switched on, so product and price imports are for admins only. Ask an admin to run this file.");
  for (const area of KIND_INFO[kind].area) {
    if (!(await requireStaff(area))) throw new UserError(kind === "STOCK" ? "Stock imports need access to Inventory as well. Ask an admin." : "Customer imports need access to Customers as well. Ask an admin.");
  }
  return u;
}

const fileFor = (jobId: string) => path.join(DIR, `${jobId.replace(/[^a-z0-9]/gi, "")}.csv`);

async function cleanupOld() {
  try {
    const names = await fs.readdir(DIR);
    const now = Date.now();
    await Promise.all(
      names.filter((n) => n.endsWith(".csv")).map(async (n) => {
        const st = await fs.stat(path.join(DIR, n)).catch(() => null);
        if (st && now - st.mtimeMs > TTL_MS) await fs.unlink(path.join(DIR, n)).catch(() => {});
      }),
    );
  } catch {
    /* folder not created yet */
  }
}

/** Reads the upload as UTF-8, falling back to Windows-1252 (Excel's plain "CSV" on Windows). */
function decode(buf: Buffer, notes: string[]) {
  if (buf.subarray(0, 2).toString("latin1") === "PK") throw new UserError("This looks like an Excel workbook (.xlsx). In Excel choose File → Save As → “CSV UTF-8 (Comma delimited)” and upload that file.");
  if (buf.includes(0)) throw new UserError("This doesn't look like a CSV text file. Save it as “CSV UTF-8” and try again.");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    notes.push("The file isn't UTF-8, so it was read as Windows (Excel) text. Check that ₹ and special letters look right, or save as “CSV UTF-8” next time.");
    return new TextDecoder("windows-1252").decode(buf);
  }
}

/** Only keeps the parts of the row report worth storing. */
const slim = (r: RowResult) => ({ row: r.row, status: r.status, key: r.key, label: r.label, changes: r.changes.slice(0, 12), errors: r.errors, warnings: r.warnings, flagged: r.flagged });

export async function previewImport(_prev: PreviewState | undefined, fd: FormData): Promise<PreviewState> {
  const kind = String(fd.get("kind") ?? "");
  try {
    if (!isImportKind(kind)) return { error: "Choose what you're importing." };
    const u = await guard(kind);
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file to upload." };
    if (file.size > MAX_BYTES) return { error: "The file is bigger than 2 MB. Split it into smaller files (up to 5,000 rows each)." };
    const fileName = (file.name || "upload.csv").replace(/[^\w .()-]/g, "_").slice(0, 120);
    if (!/\.(csv|txt|tsv)$/i.test(fileName)) return { error: "Upload a .csv file. In Excel, use File → Save As → “CSV UTF-8 (Comma delimited)”." };
    const notes: string[] = [];
    const text = decode(Buffer.from(await file.arrayBuffer()), notes);
    const parsed = parseCsv(text);
    if (parsed.delimiter === ";") notes.push("Columns are separated by semicolons; that's fine.");
    if (parsed.delimiter === "\t") notes.push("Columns are separated by tabs; that's fine.");
    const options = { createCategories: fd.get("createCategories") === "on", stockMode: fd.get("stockMode") === "add" ? ("add" as const) : ("new" as const) };
    const { results, summary } = await preview(kind, db, parsed, { fileName, actor: u.phone, ...options });

    await cleanupOld();
    const job = await db.importJob.create({
      data: {
        kind, fileName, status: "PREVIEWED", rowCount: results.length, createdBy: u.phone,
        summary: JSON.stringify({ options, preview: summary, rows: results.filter((r) => r.status === "error" || r.warnings.length).slice(0, 5000).map(slim) }),
      },
    });
    await fs.mkdir(DIR, { recursive: true });
    await fs.writeFile(fileFor(job.id), text, { encoding: "utf8", mode: 0o600 });
    return {
      jobId: job.id, kind, fileName, summary, notes, at: Date.now(),
      rows: results.slice(0, SHOW_ROWS).map(slim),
      errorRows: results.filter((r) => r.status === "error").slice(0, SHOW_ROWS).map(slim),
    };
  } catch (e) {
    if (e instanceof UserError || e instanceof CsvError) return { error: e.message };
    console.error("import preview failed", e);
    return { error: "Something went wrong while reading the file. Please try again." };
  }
}

export async function applyImport(_prev: ApplyState | undefined, fd: FormData): Promise<ApplyState> {
  const jobId = String(fd.get("jobId") ?? "");
  const skipErrors = fd.get("skipErrors") === "on";
  try {
    const job = await db.importJob.findUnique({ where: { id: jobId } });
    if (!job || !isImportKind(job.kind)) return { error: "This import wasn't found. Upload the file again." };
    const kind = job.kind;
    const u = await guard(kind);
    if (job.status !== "PREVIEWED") return { error: job.status === "APPLIED" ? "This file has already been applied." : "This import can't be applied any more. Upload the file again." };
    const text = await fs.readFile(fileFor(job.id), "utf8").catch(() => null);
    if (!text || Date.now() - job.createdAt.getTime() > TTL_MS) return { error: "This preview has expired (previews are kept for 24 hours). Upload the file again." };
    const stored = JSON.parse(job.summary || "{}") as { options?: { createCategories?: boolean; stockMode?: "new" | "add" } };
    const parsed = parseCsv(text);

    let out: Awaited<ReturnType<typeof apply>>;
    try {
      out = await db.$transaction(
        async (tx) => {
          // Claim the job first so a double click can't apply the same file twice.
          const claimed = await tx.importJob.updateMany({ where: { id: job.id, status: "PREVIEWED" }, data: { status: "APPLIED", appliedAt: new Date() } });
          if (claimed.count === 0) throw new UserError("This file has already been applied.");
          return apply(kind, tx, parsed, { fileName: job.fileName, actor: u.phone, ...stored.options, skipErrors });
        },
        { timeout: 180_000, maxWait: 20_000 },
      );
    } catch (e) {
      if (e instanceof ImportBlocked) {
        return {
          error: `Nothing was changed: ${e.message}. Things may have changed since the preview — fix the rows below, or tick “Skip rows with errors”.`,
          kind, summary: e.summary, errorRows: e.results.filter((r) => r.status === "error").slice(0, SHOW_ROWS).map(slim),
        };
      }
      if (e instanceof UserError) return { error: e.message };
      console.error("import apply failed", e);
      await db.importJob.update({ where: { id: job.id }, data: { status: "FAILED", summary: JSON.stringify({ ...stored, failure: String((e as Error)?.message ?? e).slice(0, 500) }) } }).catch(() => {});
      return { error: "The import failed and nothing was changed. Please try again, or contact support if it keeps happening." };
    }

    const applied = out.summary.create + out.summary.update;
    await db.importJob.update({
      where: { id: job.id },
      data: {
        summary: JSON.stringify({
          ...stored, skipErrors, preview: undefined, applied: out.summary,
          products: out.links.products.slice(0, 500),
          rows: out.results.filter((r) => r.status === "error" || r.warnings.length).slice(0, 5000).map(slim),
        }),
      },
    });
    await fs.unlink(fileFor(job.id)).catch(() => {});

    const s = out.summary;
    const counts = [`${s.create} created`, `${s.update} updated`, `${s.skip} unchanged`, s.error ? `${s.error} row${s.error === 1 ? "" : "s"} with errors skipped` : ""].filter(Boolean).join(", ");
    await logActivity(u.phone, kind === "STOCK" ? "inventory" : kind === "CUSTOMERS" || kind === "ORDERS" ? "customers" : "products", `imported ${({ PRODUCTS: "products", PRICES: "prices", CUSTOMERS: "customers", ORDERS: "past orders", REVIEWS: "reviews", STOCK: "stock" } as const)[kind]} from CSV`, {
      target: job.fileName, detail: `${s.total} rows: ${counts}`,
    });
    if (kind === "STOCK" && out.links.variantIds.length) {
      void import("@/lib/catalog/backInStock").then((m) => m.kickBackInStock(out.links.variantIds)); // tell shoppers waiting for these packs
    }
    revalidatePath("/admin/products");
    revalidatePath("/admin/inventory");
    revalidatePath("/admin/customers");
    revalidatePath("/admin/import");
    revalidatePath("/");
    revalidatePath("/c/[slug]", "page");
    revalidatePath("/p/[slug]", "page");
    revalidatePath("/search");
    return { ok: true, kind, summary: s, applied, skippedErrors: s.error, products: out.links.products.slice(0, 100) };
  } catch (e) {
    if (e instanceof UserError || e instanceof CsvError) return { error: e.message };
    console.error("import apply failed", e);
    return { error: "Something went wrong. Nothing was changed. Please try again." };
  }
}
