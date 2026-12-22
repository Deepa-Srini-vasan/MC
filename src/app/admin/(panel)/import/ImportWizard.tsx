"use client";

import Link from "next/link";
import { useRef, useState, type DragEvent } from "react";
import { useServerForm } from "@/components/useServerForm";
import { applyImport, previewImport, type ApplyState, type PreviewState } from "../../importActions";
import type { ImportKind, RowResult } from "@/lib/core/csvImport";
import { Icon } from "../icons";

export type KindView = {
  kind: ImportKind;
  title: string;
  blurb: string;
  columns: { label: string; help: string; required?: "always" | "new"; clearable: boolean }[];
};

const KIND_ICON: Record<ImportKind, { icon: string; tint: string }> = {
  PRODUCTS: { icon: "box", tint: "bg-leaf-100 text-leaf-700" },
  PRICES: { icon: "rupee", tint: "bg-grain-100 text-grain-700" },
  STOCK: { icon: "layers", tint: "bg-sky-100 text-sky-800" },
  CUSTOMERS: { icon: "users", tint: "bg-rose-100 text-rose-800" },
  ORDERS: { icon: "box", tint: "bg-violet-100 text-violet-800" },
  REVIEWS: { icon: "star", tint: "bg-amber-100 text-amber-800" },
};

export function ImportWizard({ kinds, initial }: { kinds: KindView[]; initial: ImportKind }) {
  const [kind, setKind] = useState<ImportKind>(initial);
  const [round, setRound] = useState(0);
  const view = kinds.find((k) => k.kind === kind) ?? kinds[0];
  return (
    <>
      <section className="card p-5" aria-labelledby="step1-h">
        <h2 id="step1-h" className="mb-3 text-lg"><span className="text-ink-faint">1.</span> What are you importing?</h2>
        <fieldset className="grid gap-3 sm:grid-cols-3">
          <legend className="sr-only">Import type</legend>
          {kinds.map((k) => (
            <label
              key={k.kind}
              className={`flex cursor-pointer gap-3 rounded-2xl border-2 p-4 transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-leaf-500 ${kind === k.kind ? "border-leaf-500 bg-leaf-50" : "border-line bg-white hover:border-leaf-200"}`}
            >
              <input type="radio" name="importKind" value={k.kind} checked={kind === k.kind} onChange={() => setKind(k.kind)} className="sr-only" />
              <span className={`clay h-10 w-10 shrink-0 ${KIND_ICON[k.kind].tint}`}><Icon name={KIND_ICON[k.kind].icon} /></span>
              <span className="grid gap-0.5">
                <span className="font-bold">{k.title}</span>
                <span className="text-xs text-ink-soft">{k.blurb}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </section>

      <Round key={`${kind}-${round}`} view={view} onReset={() => setRound((r) => r + 1)} />

      <details className="card p-5">
        <summary className="cursor-pointer font-bold">Column guide: {view.title}</summary>
        <p className="mt-2 text-sm text-ink-soft">
          Headings can be in any order and aren&apos;t case-sensitive; common names like “Selling price” or “MRP (₹)” are recognised. Extra columns are ignored.
          Amounts are in rupees (₹, commas and spaces are fine). A blank cell keeps the current value; “-” clears fields marked “can clear”.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <caption className="sr-only">Columns for {view.title}</caption>
            <thead className="border-b border-line text-left text-xs uppercase"><tr><th className="py-2 pr-3">Column</th><th className="pr-3">Needed?</th><th>What to put</th></tr></thead>
            <tbody className="divide-y divide-line">
              {view.columns.map((c) => (
                <tr key={c.label}>
                  <td className="whitespace-nowrap py-2 pr-3 font-semibold">{c.label}</td>
                  <td className="whitespace-nowrap pr-3 text-xs">
                    {c.required === "always" ? <span className="pill bg-grain-100 text-grain-700">Every row</span> : c.required === "new" ? <span className="pill bg-leaf-100 text-leaf-800">For new items</span> : <span className="text-ink-faint">Optional</span>}
                    {c.clearable && <span className="ml-1 text-ink-faint">· can clear</span>}
                  </td>
                  <td className="py-2 text-ink-soft">{c.help}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

function Round({ view, onReset }: { view: KindView; onReset: () => void }) {
  const kind = view.kind;
  const [pv, submitPreview, previewing] = useServerForm<PreviewState | undefined>(previewImport);
  const [ap, submitApply, applying] = useServerForm<ApplyState | undefined>(applyImport);
  const [fileName, setFileName] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const done = ap?.ok;

  const onDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files;
    if (f.length && fileRef.current) {
      fileRef.current.files = f;
      setFileName(f[0].name);
    }
  };

  return (
    <>
      {!done && (
        <section className="card grid gap-4 p-5" aria-labelledby="step2-h">
          <h2 id="step2-h" className="text-lg"><span className="text-ink-faint">2.</span> Get the template, fill it in, upload it</h2>
          <div className="flex flex-wrap gap-2">
            <a href={`/api/admin/import/template/${kind}`} className="btn-ghost" download>Download template</a>
            {(kind === "PRODUCTS" || kind === "PRICES") && <a href={`/api/admin/import/template/${kind}?fill=current`} className="btn-ghost" download>Download current {kind === "PRODUCTS" ? "catalogue" : "prices"} to edit</a>}
          </div>
          <p className="text-xs text-ink-soft">The template&apos;s example rows (SKUs starting with EXAMPLE-) are refused on import, so delete them first. In Excel, save as “CSV UTF-8 (Comma delimited)”.</p>

          <form method="post" encType="multipart/form-data" onSubmit={submitPreview} className="grid gap-4" aria-busy={previewing}>
            <input type="hidden" name="kind" value={kind} />
            {kind === "PRODUCTS" && (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="createCategories" className="mt-1 h-4 w-4 accent-[rgb(var(--leaf-700))]" />
                <span><b>Create missing categories</b><span className="block text-xs text-ink-soft">Otherwise rows with a category that doesn&apos;t exist yet are shown as errors.</span></span>
              </label>
            )}
            {kind === "STOCK" && (
              <fieldset className="grid gap-2 text-sm">
                <legend className="label mb-1">If a batch number already exists for that SKU</legend>
                <label className="flex items-start gap-2"><input type="radio" name="stockMode" value="new" defaultChecked className="mt-1 h-4 w-4" /><span><b>Show an error</b> (recommended: avoids counting the same delivery twice)</span></label>
                <label className="flex items-start gap-2"><input type="radio" name="stockMode" value="add" className="mt-1 h-4 w-4" /><span><b>Add to existing batch</b>: increases its stock and records a receive movement</span></label>
              </fieldset>
            )}
            <div>
              <input
                ref={fileRef}
                id="csvfile"
                type="file"
                name="file"
                accept=".csv,.txt,.tsv,text/csv"
                className="peer sr-only"
                required
                onChange={(e) => setFileName(e.target.files?.[0]?.name ?? "")}
              />
              <label
                htmlFor="csvfile"
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
                className={`flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-4 py-8 text-center transition peer-focus-visible:ring-2 peer-focus-visible:ring-leaf-500 ${dragging ? "border-leaf-500 bg-leaf-50" : "border-leaf-200 bg-white hover:border-leaf-500"}`}
              >
                <span className="clay h-12 w-12 bg-leaf-100 text-leaf-700"><Icon name="up" className="h-6 w-6" /></span>
                <span className="font-bold">{fileName ? fileName : "Drop your CSV here, or click to choose"}</span>
                <span className="text-xs text-ink-soft">.csv up to 2 MB · 5,000 rows</span>
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button className="btn-primary" disabled={previewing}>{previewing ? "Checking…" : pv?.jobId ? "Check again" : "Check file"}</button>
              <span className="text-xs text-ink-soft">Nothing is saved at this step.</span>
            </div>
            {pv?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{pv.error}</p>}
          </form>
        </section>
      )}

      {pv?.jobId && pv.summary && !done && (
        <Preview key={pv.jobId} pv={pv} applying={applying} submitApply={submitApply} ap={ap} />
      )}

      {done && ap?.summary && (
        <section className="card grid gap-4 p-5" aria-labelledby="done-h" role="status">
          <div className="flex items-center gap-3">
            <span className="clay h-11 w-11 bg-emerald-50 text-emerald-700"><Icon name="check" className="h-6 w-6" /></span>
            <div>
              <h2 id="done-h" className="text-lg">Import applied</h2>
              <p className="text-sm text-ink-soft">
                {kind === "STOCK" ? `${plural(ap.summary.create, "new batch", "new batches")} received, ${plural(ap.summary.update, "batch", "batches")} topped up` : `${ap.summary.create} created, ${ap.summary.update} updated`}, {ap.summary.skip} unchanged
                {ap.skippedErrors ? `, ${plural(ap.skippedErrors, "row", "rows")} with errors skipped` : ""}.
              </p>
            </div>
          </div>
          {ap.products && ap.products.length > 0 && (
            <div>
              <h3 className="label mb-2">Products {kind === "PRODUCTS" ? "created or updated" : "affected"}</h3>
              <ul className="flex flex-wrap gap-2">
                {ap.products.map((p) => (
                  <li key={p.id}>
                    <Link href={`/admin/products/${p.id}`} className="pill bg-leaf-50 text-leaf-800 hover:underline">
                      {p.created && <span className="mr-1 text-emerald-700">New</span>}{p.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" onClick={onReset}>Import another file</button>
            {kind === "STOCK" ? <Link href="/admin/inventory" className="btn-ghost">Go to inventory</Link> : kind === "CUSTOMERS" ? <Link href="/admin/customers" className="btn-ghost">Go to customers</Link> : <Link href="/admin/products" className="btn-ghost">Go to products</Link>}
          </div>
        </section>
      )}
    </>
  );
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

const PILL: Record<string, { cls: string; label: string; stock?: string }> = {
  create: { cls: "bg-emerald-50 text-emerald-800", label: "New", stock: "Receive" },
  update: { cls: "bg-sky-50 text-sky-800", label: "Update", stock: "Top up" },
  skip: { cls: "bg-line text-ink-soft", label: "No change" },
  error: { cls: "bg-red-50 text-red-800", label: "Error" },
};

function Preview({ pv, ap, applying, submitApply }: { pv: PreviewState; ap: ApplyState | undefined; applying: boolean; submitApply: (e: React.FormEvent<HTMLFormElement>) => void }) {
  const s = pv.summary!;
  const [filter, setFilter] = useState<"all" | "errors" | "warnings">(s.error ? "errors" : "all");
  const [skip, setSkip] = useState(false);
  const n = s.create + s.update;
  const stock = pv.kind === "STOCK";
  const blocked = n === 0 || (s.error > 0 && !skip);
  const rows: RowResult[] =
    filter === "errors" ? pv.errorRows ?? [] : filter === "warnings" ? (pv.rows ?? []).filter((r) => r.warnings.length || r.flagged) : pv.rows ?? [];
  const tiles = [
    { label: stock ? "New batches" : "New", value: s.create, cls: "bg-emerald-50 text-emerald-800" },
    { label: stock ? "Top-ups" : "Updates", value: s.update, cls: "bg-sky-50 text-sky-800" },
    { label: "No change", value: s.skip, cls: "bg-line/60 text-ink-soft" },
    { label: "Errors", value: s.error, cls: s.error ? "bg-red-50 text-red-800" : "bg-line/60 text-ink-soft" },
    { label: pv.kind === "STOCK" ? "Warnings" : "Big price changes", value: pv.kind === "STOCK" ? s.warnings : s.flagged, cls: (pv.kind === "STOCK" ? s.warnings : s.flagged) ? "bg-grain-100 text-grain-700" : "bg-line/60 text-ink-soft" },
  ];

  return (
    <section className="card grid gap-4 p-5" aria-labelledby="step3-h">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 id="step3-h" className="text-lg"><span className="text-ink-faint">3.</span> Check the preview</h2>
        <a href={`/api/admin/import/report/${pv.jobId}`} className="text-sm font-semibold text-leaf-700 underline" download>Download errors & warnings (CSV)</a>
      </div>
      <p className="text-sm text-ink-soft" aria-live="polite">
        <b className="text-ink">{pv.fileName}</b>: {s.total.toLocaleString("en-IN")} rows checked. Row numbers match your spreadsheet (headings are row 1).
      </p>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {tiles.map((t) => (
          <li key={t.label} className={`rounded-2xl px-4 py-3 ${t.cls}`}>
            <span className="block text-2xl font-extrabold tnum">{t.value.toLocaleString("en-IN")}</span>
            <span className="text-xs font-semibold">{t.label}</span>
          </li>
        ))}
      </ul>
      {(pv.notes?.length || s.ignoredColumns.length > 0) && (
        <ul className="grid gap-1 rounded-xl bg-leaf-50 px-4 py-3 text-sm text-leaf-900">
          {pv.notes?.map((note) => <li key={note}>{note}</li>)}
          {s.ignoredColumns.length > 0 && <li>Ignored columns (not imported): {s.ignoredColumns.map((c) => `“${c}”`).join(", ")}.</li>}
        </ul>
      )}

      <div role="radiogroup" aria-label="Show rows" className="flex flex-wrap gap-2">
        {([["all", `All rows${s.total > 200 ? " (first 200)" : ""}`], ["errors", `Errors only (${s.error})`], ["warnings", "Warnings"]] as const).map(([v, l]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={filter === v}
            onClick={() => setFilter(v)}
            className={`rounded-full px-4 py-1.5 text-sm font-bold ${filter === v ? "bg-leaf-700 text-white" : "bg-white text-ink shadow-[0_0_0_1px_rgb(var(--line))]"}`}
          >
            {l}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full min-w-[720px] text-sm">
          <caption className="sr-only">Preview of rows in {pv.fileName}</caption>
          <thead className="border-b border-line bg-white text-left text-xs uppercase">
            <tr><th className="px-3 py-2">Row</th><th>Result</th><th>{stock ? "SKU / batch" : "SKU"}</th><th className="px-3">Details</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.length === 0 && <tr><td colSpan={4} className="px-3 py-6 text-center text-ink-soft">No rows to show.</td></tr>}
            {rows.map((r) => (
              <tr key={r.row} className={r.status === "error" ? "bg-red-50/40" : ""}>
                <td className="px-3 py-2 align-top tnum font-semibold">{r.row}</td>
                <td className="whitespace-nowrap py-2 align-top">
                  <span className={`pill ${PILL[r.status].cls}`}>{(stock && PILL[r.status].stock) || PILL[r.status].label}</span>
                  {r.flagged && <span className="pill ml-1 bg-grain-100 text-grain-700">Big change</span>}
                </td>
                <td className="py-2 pr-3 align-top font-mono text-xs">{r.key || "—"}</td>
                <td className="px-3 py-2 align-top">
                  {r.label && <span className="block font-semibold">{r.label}</span>}
                  <ul className="grid gap-0.5">
                    {r.errors.map((m, i) => <li key={`e${i}`} className="text-red-800"><span className="sr-only">Error: </span>{m}</li>)}
                    {r.warnings.map((m, i) => <li key={`w${i}`} className="text-grain-700"><span className="sr-only">Warning: </span>{m}</li>)}
                    {r.status !== "error" && r.changes.map((m, i) => <li key={`c${i}`} className="text-ink-soft">{m}</li>)}
                  </ul>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {filter === "errors" && s.error > (pv.errorRows?.length ?? 0) && <p className="text-xs text-ink-soft">Showing the first {pv.errorRows?.length} errors. Download the report for all of them.</p>}

      <form
        method="post"
        onSubmit={(e) => {
          if (!window.confirm(`Apply ${n} change${n === 1 ? "" : "s"} from ${pv.fileName}?${s.error && skip ? ` ${s.error} rows with errors will be skipped.` : ""}`)) {
            e.preventDefault();
            return;
          }
          submitApply(e);
        }}
        className="grid gap-3 border-t border-line pt-4"
        aria-busy={applying}
      >
        <input type="hidden" name="jobId" value={pv.jobId} />
        {s.error > 0 && (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="skipErrors" checked={skip} onChange={(e) => setSkip(e.target.checked)} className="mt-1 h-4 w-4" />
            <span><b>Skip rows with errors</b> and apply the rest. Otherwise fix the {s.error} row{s.error === 1 ? "" : "s"} and check the file again.</span>
          </label>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn-primary disabled:cursor-not-allowed disabled:opacity-50" disabled={blocked || applying}>
            {applying ? "Applying…" : `Apply ${n.toLocaleString("en-IN")} change${n === 1 ? "" : "s"}`}
          </button>
          <span className="text-xs text-ink-soft">
            {n === 0 ? "Nothing to change." : "All or nothing: if anything fails, no changes are saved."}
          </span>
        </div>
        {ap?.error && (
          <div role="alert" className="grid gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
            <p>{ap.error}</p>
            {ap.errorRows && ap.errorRows.length > 0 && (
              <ul className="list-disc pl-5">{ap.errorRows.slice(0, 20).map((r) => <li key={r.row}>Row {r.row}: {r.errors.join(" ")}</li>)}</ul>
            )}
          </div>
        )}
      </form>
    </section>
  );
}
