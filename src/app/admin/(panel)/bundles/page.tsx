import Link from "next/link";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { bundleStats, describeBox, eligiblePacks } from "@/lib/catalog/bundles";
import { pageGuard } from "../guard";
import { ActionForm } from "../products/ActionForm";
import { Icon } from "../icons";
import { toggleBundle, deleteBundle } from "../../bundleActions";
import { bundleStatus, nice } from "./data";
import { BUILD_A_BOX } from "@/lib/core/features";

export const metadata = { title: "Build-a-box" };

export default async function Bundles({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  await pageGuard("products");
  const { deleted } = await searchParams;
  const now = new Date();
  const [bundles, stats] = await Promise.all([db.bundle.findMany({ orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }, { createdAt: "desc" }] }), bundleStats()]);
  const packCounts = await Promise.all(bundles.map((b) => eligiblePacks(b).then((p) => p.length)));
  const total = [...stats.values()].reduce((a, s) => ({ boxes: a.boxes + s.boxes, revenue: a.revenue + s.revenuePaise, saving: a.saving + s.savingPaise }), { boxes: 0, revenue: 0, saving: 0 });
  return (
    <div className="grid max-w-5xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 page-title"><Icon name="box" className="h-6 w-6" /> Build-a-box</h1>
          <p className="text-sm text-ink-soft">Customers fill a box with packs they choose (e.g. “any 5 snacks for ₹499”). The box price is checked and applied in the cart; packs in a box don’t get automatic offers or coupons.</p>
        </div>
        <Link href="/admin/bundles/new" className="btn-primary">New box</Link>
      </div>
      {!BUILD_A_BOX && (
        <p className="rounded-xl bg-grain-50 px-4 py-3 text-sm text-grain-700">
          Build a box is <b>switched off on the store</b>: customers don&apos;t see it in the menu and the box pages are hidden. Your boxes are kept here; ask your developer to switch the feature back on (BUILD_A_BOX in src/lib/core/features.ts).
        </p>
      )}
      {deleted && <p role="status" className="text-sm text-leaf-700">Box deleted.</p>}

      <section className="card grid grid-cols-3 gap-4 p-5" aria-label="All boxes">
        <div><p className="text-xs text-ink-soft">Boxes sold</p><p className="tnum text-xl font-bold">{total.boxes}</p></div>
        <div><p className="text-xs text-ink-soft">Box revenue</p><p className="tnum text-xl font-bold">{rupees(total.revenue)}</p></div>
        <div><p className="text-xs text-ink-soft">Avg saving per box</p><p className="tnum text-xl font-bold">{total.boxes ? rupees(Math.round(total.saving / total.boxes)) : "—"}</p></div>
      </section>

      <ul className="grid gap-3">
        {bundles.length === 0 && <li className="card p-5 text-sm text-ink-soft">No boxes yet.</li>}
        {bundles.map((b, i) => {
          const st = bundleStatus(b, now);
          const s = stats.get(b.id);
          return (
            <li key={b.id} className="card grid gap-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="grid min-w-0 gap-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <Link href={`/admin/bundles/${b.id}`} className="text-base font-bold hover:text-leaf-700">{b.name}</Link>
                    <span className={`pill ${st.cls}`}>{st.label}</span>
                    <span className="pill bg-grain-50 text-grain-700">{describeBox(b)}</span>
                  </p>
                  <p className="text-xs text-ink-soft">
                    /boxes/{b.slug} · {packCounts[i]} pack{packCounts[i] === 1 ? "" : "s"} to pick from now{b.maxPerItem ? ` · max ${b.maxPerItem} of each` : ""} · {b.startsAt ? `from ${nice(b.startsAt)}` : "no start date"} · {b.endsAt ? `until ${nice(b.endsAt)}` : "no end date"}
                  </p>
                  {(packCounts[i] === 0 || (b.maxPerItem > 0 && packCounts[i] * b.maxPerItem < b.boxSize)) && <p className="text-xs font-semibold text-red-700">Not enough packs in stock to fill a box.</p>}
                  <p className="tnum text-xs">
                    <b>{s?.boxes ?? 0}</b> sold · <b>{rupees(s?.revenuePaise ?? 0)}</b> revenue · avg saving <b>{s?.boxes ? rupees(Math.round(s.savingPaise / s.boxes)) : "—"}</b>
                  </p>
                </div>
                <div className="flex flex-wrap items-start gap-2">
                  <Link href={`/admin/bundles/${b.id}`} className="btn-ghost">Edit</Link>
                  <a href={`/boxes/${b.slug}${st.label === "Live" ? "" : "?preview=1"}`} target="_blank" rel="noreferrer" className="btn-ghost">View<span className="sr-only"> {b.name} on the store (opens in a new tab)</span></a>
                  <ActionForm action={toggleBundle} className="grid gap-1">
                    <input type="hidden" name="id" value={b.id} />
                    <button className="btn-ghost" aria-label={`${b.isActive ? "Turn off" : "Turn on"} box ${b.name}`}>{b.isActive ? "Turn off" : "Turn on"}</button>
                  </ActionForm>
                  <ActionForm action={deleteBundle} confirm={`Delete box ${b.name}? This can't be undone. (A box that is on orders is turned off instead.)`} className="grid max-w-xs gap-1">
                    <input type="hidden" name="id" value={b.id} />
                    <button className="btn-ghost text-red-700 hover:border-red-400" aria-label={`Delete box ${b.name}`}>Delete</button>
                  </ActionForm>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
