import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { bundleStats, splitIds } from "@/lib/catalog/bundles";
import { pageGuard } from "../../guard";
import { ActionForm } from "../../products/ActionForm";
import { BundleForm, type BundleFormValues } from "../BundleForm";
import { bundleFormOptions, bundlePreview, bundleStatus, ymd } from "../data";
import { toggleBundle, deleteBundle } from "../../../bundleActions";

export const metadata = { title: "Edit box" };

export default async function EditBundle({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  await pageGuard("products");
  const { id } = await params;
  const sp = await searchParams;
  const b = await db.bundle.findUnique({ where: { id } });
  if (!b) notFound();
  const [options, stats, preview, recent] = await Promise.all([
    bundleFormOptions(),
    bundleStats([b.id]),
    bundlePreview(b),
    db.order.findMany({ where: { items: { some: { bundleId: b.id } } }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, number: true } }),
  ]);
  const s = stats.get(b.id);
  const st = bundleStatus(b, new Date());
  const initial: BundleFormValues = {
    id: b.id, name: b.name, slug: b.slug, description: b.description ?? "", image: b.image, pricing: b.pricing === "FIXED_PRICE" ? "FIXED_PRICE" : "PERCENT_OFF",
    value: b.value, boxSize: b.boxSize, maxPerItem: b.maxPerItem, categoryIds: splitIds(b.categoryIds), productIds: splitIds(b.productIds),
    startsAt: ymd(b.startsAt), endsAt: ymd(b.endsAt), isActive: b.isActive, sortOrder: b.sortOrder,
  };
  const range = (x: { sum: number; saving: number } | null) => (x ? <>{rupees(x.sum - x.saving)} <span className="text-xs font-normal text-ink-soft">(packs {rupees(x.sum)}, saves {rupees(x.saving)})</span></> : "—");
  return (
    <div className="grid max-w-4xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/admin/bundles" className="text-sm text-leaf-700 underline">← All boxes</Link>
          <h1 className="flex flex-wrap items-center gap-2 page-title">{b.name} <span className={`pill text-sm ${st.cls}`}>{st.label}</span></h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/boxes/${b.slug}${st.label === "Live" ? "" : "?preview=1"}`} target="_blank" rel="noreferrer" className="btn-ghost">View on store<span className="sr-only"> (opens in a new tab)</span></a>
          <ActionForm action={toggleBundle}><input type="hidden" name="id" value={b.id} /><button className="btn-ghost">{b.isActive ? "Turn off" : "Turn on"}</button></ActionForm>
          <ActionForm action={deleteBundle} confirm={`Delete box ${b.name}? This can't be undone. (A box that is on orders is turned off instead.)`} className="max-w-xs">
            <input type="hidden" name="id" value={b.id} /><button className="btn-ghost text-red-700 hover:border-red-400">Delete</button>
          </ActionForm>
        </div>
      </div>
      {sp.created && <p role="status" className="text-sm text-leaf-700">Box created{b.isActive ? "" : " (switched off: turn it on when you're ready)"}.</p>}

      <section className="card grid grid-cols-2 gap-4 p-5 sm:grid-cols-4" aria-label="Box preview and sales">
        <div><p className="text-xs text-ink-soft">Packs to pick from now</p><p className="tnum text-xl font-bold">{preview.packs} <span className="text-sm font-normal text-ink-soft">from {preview.products} product{preview.products === 1 ? "" : "s"}</span></p></div>
        <div><p className="text-xs text-ink-soft">Boxes sold</p><p className="tnum text-xl font-bold">{s?.boxes ?? 0}</p></div>
        <div><p className="text-xs text-ink-soft">Box revenue</p><p className="tnum text-xl font-bold">{rupees(s?.revenuePaise ?? 0)}</p></div>
        <div><p className="text-xs text-ink-soft">Avg saving per box</p><p className="tnum text-xl font-bold">{s?.boxes ? rupees(Math.round(s.savingPaise / s.boxes)) : "—"}</p></div>
        <div className="col-span-2 text-sm sm:col-span-4">
          {preview.fillable ? (
            <p>Cheapest box: <b className="tnum">{range(preview.cheapest)}</b> · Dearest box: <b className="tnum">{range(preview.dearest)}</b></p>
          ) : (
            <p className="font-semibold text-red-700">There aren’t enough packs in stock to fill a box of {b.boxSize}{b.maxPerItem ? ` (max ${b.maxPerItem} of each)` : ""}.</p>
          )}
          {preview.cheapest && preview.cheapest.saving === 0 && <p className="text-xs text-grain-700">The cheapest box costs less than the box price, so customers picking the cheapest packs get no saving (they never pay more than the packs’ price).</p>}
        </div>
        {recent.length > 0 && (
          <div className="col-span-2 text-sm sm:col-span-4">
            <p className="text-xs text-ink-soft">Latest orders with this box</p>
            <p className="flex flex-wrap gap-x-3 gap-y-1">{recent.map((r) => <Link key={r.id} href={`/admin/orders/${r.id}`} className="tnum underline">{r.number}</Link>)}</p>
          </div>
        )}
      </section>

      <BundleForm initial={initial} options={options} />
    </div>
  );
}
