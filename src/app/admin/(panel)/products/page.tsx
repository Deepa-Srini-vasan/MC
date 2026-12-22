import Link from "next/link";
import { nutritionMissing } from "@/lib/catalog/nutrition";
import { treeOrder } from "@/lib/catalog/categoryTree";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { pageGuard } from "../guard";
import { findProducts, readFilters, STATUSES } from "./query";
import { ScheduleBadges } from "./ScheduleBadges";
import { getSettings } from "@/lib/core/settings";
import { deleteProduct, toggleProductVisibility } from "../../catalogActions";
import { RowActions } from "../RowActions";

export const metadata = { title: "Products" };

export default async function Products({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageGuard("products");
  const sp = await searchParams;
  const filters = readFilters(sp);
  const [products, categories, total] = await Promise.all([
    findProducts(filters),
    db.category.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true, parentId: true, sortOrder: true } }).then(treeOrder),
    db.product.count(),
  ]);
  const [waitingChanges, waitingVideos, approvalOn] = await Promise.all([db.productChange.count({ where: { status: "PENDING" } }), db.productVideo.count({ where: { approved: false } }), getSettings().then((s) => s.productApprovalOn === 1)]);
  const waiting = waitingChanges + waitingVideos;
  const noNutrition = (await db.product.findMany({ where: { isActive: true }, select: { id: true, name: true, nutrition: true }, orderBy: { name: "asc" } })).filter((p) => nutritionMissing(p.nutrition));
  const filtered = !!(filters.q || filters.category || filters.status);
  const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v) as [string, string][]).toString();
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Products</h1>
        <div className="flex flex-wrap gap-2">
          {(approvalOn || waiting > 0) && (
            <Link href="/admin/products/approvals" className={waiting ? "btn-primary" : "btn-ghost"}>Approvals{waiting ? ` (${waiting})` : ""}</Link>
          )}
          <Link href="/admin/categories" className="btn-ghost">Categories</Link>
          <a href={`/api/admin/products/export${qs ? `?${qs}` : ""}`} className="btn-ghost" download>Export CSV</a>
          <Link href="/admin/import?kind=products" className="btn-ghost">Import CSV</Link>
          <Link href="/admin/products/new" className="btn-primary">Add product</Link>
        </div>
      </div>
      {noNutrition.length > 0 && (
        <section id="nutrition-missing" className="rounded-lg bg-grain-50 px-4 py-3 text-sm">
          <b>{noNutrition.length} live product{noNutrition.length === 1 ? " has" : "s have"} no nutrition values yet.</b>{" "}
          Customers see “printed on the pack label” until you copy the values per 100 g from the label:{" "}
          {noNutrition.map((p, i) => <span key={p.id}>{i > 0 && ", "}<Link href={`/admin/products/${p.id}`} className="underline">{p.name}</Link></span>)}
        </section>
      )}
      {sp.deleted && <p role="status" className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-leaf-800">Product deleted.</p>}

      <form method="get" className="card grid gap-3 p-4 sm:grid-cols-[2fr_1fr_1fr_auto_auto] sm:items-end" role="search" aria-label="Filter products">
        <div><label className="label" htmlFor="pq">Search name or SKU</label><input id="pq" name="q" type="search" defaultValue={filters.q} className="input" placeholder="e.g. ragi or NFZ-RN-200" /></div>
        <div>
          <label className="label" htmlFor="pc">Category</label>
          <select id="pc" name="category" defaultValue={filters.category ?? ""} className="input">
            <option value="">All categories</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.depth ? `— ${c.name}` : c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ps">Status</label>
          <select id="ps" name="status" defaultValue={filters.status ?? ""} className="input">
            <option value="">Any status</option>
            {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </div>
        <button className="btn-primary">Filter</button>
        {filtered ? <Link href="/admin/products" className="btn-ghost text-center">Clear</Link> : <span className="hidden sm:block" />}
      </form>

      <p className="text-sm text-ink-soft" aria-live="polite">
        {filtered ? `${products.length} of ${total} products match.` : `${total} products.`} Out-of-stock counts only unexpired batches of pack sizes that are on sale.
      </p>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
            <tr><th className="px-4 py-3">Product</th><th>Category</th><th>SKUs</th><th>Price from</th><th className="text-right">Stock</th><th className="px-4">Status</th><th scope="col" className="row-actions px-4">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {products.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-ink-soft">No products match these filters.</td></tr>
            )}
            {products.map((p) => {
              const prices = p.variants.filter((v) => v.isActive).map((v) => v.pricePaise);
              const from = prices.length ? Math.min(...prices) : NaN;
              return (
                <tr key={p.id} className="group hover:bg-leaf-50">
                  <td className="px-4 py-3">
                    <Link href={`/admin/products/${p.id}`} className="flex items-center gap-3 font-semibold text-leaf-700 hover:underline">
                      {p.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.imageUrl} alt="" className="h-10 w-10 shrink-0 rounded border border-line object-cover" loading="lazy" />
                      ) : (
                        <span className="h-10 w-10 shrink-0 rounded" style={{ background: p.imageColor }} aria-hidden />
                      )}
                      {p.name}
                    </Link>
                  </td>
                  <td className="whitespace-nowrap">{p.category.name}</td>
                  <td className="font-mono text-xs text-ink-soft">
                    {p.variants.length === 0 ? "—" : p.variants.slice(0, 3).map((v) => <span key={v.id} className={`block ${v.isActive ? "" : "line-through"}`}>{v.sku}</span>)}
                    {p.variants.length > 3 && <span className="block">+{p.variants.length - 3} more</span>}
                  </td>
                  <td className="tnum">{isFinite(from) ? rupees(from) : "—"}</td>
                  <td className={`tnum text-right font-semibold ${p.stock === 0 ? "text-red-700" : ""}`}>{p.stock}</td>
                  <td className="px-4">
                    <span className="flex flex-wrap gap-1">
                      <ScheduleBadges p={p} />
                      {p.stock === 0 && <span className="pill bg-red-50 text-red-800">Out of stock</span>}
                      {!p.category.isActive && <span className="pill bg-grain-100 text-grain-700" title="Its category is switched off, so it is hidden from the store">Category off</span>}
                    </span>
                  </td>
                  <td className="row-actions px-4">
                    <RowActions label={p.name} edit={`/admin/products/${p.id}`} toggle={{ action: toggleProductVisibility, id: p.id, on: p.isActive, confirm: `Switch off “${p.name}”? It is hidden from the store until you switch it on again.` }} del={{ action: deleteProduct, id: p.id, confirm: `Delete “${p.name}” with its pack sizes and stock batches? This can't be undone. (If it was ever ordered, it can only be hidden.)` }}>
                      <a href={`/p/${p.slug}`} target="_blank" rel="noreferrer" className="btn-ghost h-8 whitespace-nowrap !px-3 text-xs" aria-label={`View ${p.name} on the store`}>View ↗</a>
                    </RowActions>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
