import Link from "next/link";
import { db } from "@/lib/core/db";
import { treeOrder } from "@/lib/catalog/categoryTree";
import { pageGuard } from "../guard";
import { ActionForm } from "../products/ActionForm";
import { saveCategory, moveCategory, deleteCategory, toggleCategory } from "../../catalogActions";
import { CategoryRow } from "./CategoryRow";

export const metadata = { title: "Categories" };

export default async function Categories() {
  await pageGuard("products");
  const rows = await db.category.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: { _count: { select: { products: true, children: true } }, products: { where: { isActive: true }, select: { id: true } }, parent: { select: { isActive: true } } },
  });
  const categories = treeOrder(rows);
  const mains = categories.filter((c) => c.depth === 0);
  // Position among siblings, for the ↑ ↓ buttons.
  const siblings = (c: (typeof categories)[number]) => categories.filter((x) => x.depth === c.depth && (c.depth === 0 || x.parentId === c.parentId));
  const subCount = categories.length - mains.length;
  return (
    <div className="grid max-w-6xl gap-6">
      <div>
        <Link href="/admin/products" className="text-sm text-ink-soft hover:underline">← Products</Link>
        <h1 className="page-title">Categories</h1>
        <p className="max-w-3xl text-sm text-ink-soft">
          Shown in this order in the store menu and on the home page. Each category has its own page at /c/<i>slug</i>.
          Sub-categories sit under a main category: the main category&rsquo;s page shows their products too, with links to each sub-category, and only main categories appear in the top menu.
        </p>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <section className="card overflow-hidden" aria-labelledby="cat-list-h">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-3 sm:px-5">
            <h2 id="cat-list-h" className="font-bold">
              All categories <span className="tnum font-semibold text-ink-soft">({mains.length} main{subCount ? ` · ${subCount} sub` : ""})</span>
            </h2>
            <p className="text-xs text-ink-soft">Use ↑ ↓ to set the menu order. Switch off hides a category and its products from the store; Delete works once it has no products or sub-categories.</p>
          </div>
          {categories.length === 0 ? (
            <p className="p-5 text-sm text-ink-soft">No categories yet. Add the first one with the form.</p>
          ) : (
            <ol className="divide-y divide-line">
              {categories.map((c) => {
                const sib = siblings(c);
                const i = sib.findIndex((x) => x.id === c.id);
                const canDelete = c._count.products === 0 && c._count.children === 0;
                const offByMain = c.isActive && c.parent?.isActive === false;
                return (
                  <CategoryRow
                    key={c.id}
                    id={c.id}
                    sub={c.depth === 1}
                    off={!c.isActive || offByMain}
                    head={
                      <div className="flex items-center gap-3">
                        <span className={`tnum grid shrink-0 place-items-center rounded-full font-bold ${c.depth ? "h-7 w-7 bg-white text-xs text-ink-soft ring-1 ring-line" : "h-9 w-9 bg-leaf-100 text-sm text-leaf-800"}`} aria-label={`Position ${i + 1}`}>{i + 1}</span>
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-x-2 font-semibold">
                            {c.depth === 1 && <span aria-hidden className="text-ink-faint">└</span>}
                            {c.name}
                            {c.depth === 1 && <span className="pill bg-line/70 text-[11px] font-medium text-ink-soft">Sub-category</span>}
                            {c._count.children > 0 && <span className="pill bg-leaf-50 text-[11px] font-medium text-leaf-800">{c._count.children} sub-categor{c._count.children === 1 ? "y" : "ies"}</span>}
                            {!c.isActive && <span className="pill bg-red-50 text-[11px] font-semibold text-red-800">Off · hidden from store</span>}
                            {offByMain && <span className="pill bg-grain-100 text-[11px] font-medium text-grain-700">Hidden: main category is off</span>}
                          </p>
                          <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-ink-soft">
                            <Link href={`/admin/products?category=${c.id}`} className="underline hover:text-leaf-700">{c._count.products} product{c._count.products === 1 ? "" : "s"}{c._count.products > 0 && ` · ${c.products.length} live`}</Link>
                            <Link href={`/c/${c.slug}`} target="_blank" className="font-mono text-leaf-700 underline">/c/{c.slug} ↗</Link>
                          </p>
                        </div>
                      </div>
                    }
                    actions={
                      <>
                        <ActionForm action={moveCategory} className="contents" messageClassName="order-last basis-full text-right text-xs">
                          <input type="hidden" name="id" value={c.id} />
                          <button name="dir" value="up" className="btn-ghost h-9 w-9 !px-0" disabled={i === 0} aria-label={`Move ${c.name} up`} title="Move up">↑</button>
                          <button name="dir" value="down" className="btn-ghost h-9 w-9 !px-0" disabled={i === sib.length - 1} aria-label={`Move ${c.name} down`} title="Move down">↓</button>
                        </ActionForm>
                        <ActionForm action={toggleCategory} className="contents" messageClassName="order-last basis-full text-right text-xs" confirm={c.isActive ? `Switch off “${c.name}”? It disappears from the store menu and home page, and its ${c._count.products} product${c._count.products === 1 ? "" : "s"}${c._count.children ? " and sub-categories" : ""} are hidden too. You can switch it back on any time.` : undefined}>
                          <input type="hidden" name="id" value={c.id} />
                          <button className={`btn-ghost h-9 px-4 text-sm ${c.isActive ? "" : "!bg-leaf-100 text-leaf-800"}`} title={c.isActive ? "Hide from the store" : "Show on the store again"}>{c.isActive ? "Switch off" : "Switch on"}</button>
                        </ActionForm>
                        <ActionForm action={deleteCategory} className="contents" messageClassName="order-last basis-full text-right text-xs" confirm={canDelete ? `Delete the category “${c.name}”? This can't be undone.` : undefined}>
                          <input type="hidden" name="id" value={c.id} />
                          <button className="btn-ghost h-9 px-4 text-sm text-red-700 hover:border-red-400" title={canDelete ? "Delete this category" : "Move its products and sub-categories out first"}>Delete</button>
                        </ActionForm>
                      </>
                    }
                  >
                    <ActionForm action={saveCategory} className="grid gap-3 sm:grid-cols-2">
                      <input type="hidden" name="id" value={c.id} />
                      <CategoryFields id={c.id} name={c.name} slug={c.slug} description={c.description} parentId={c.parentId} mains={mains.filter((m) => m.id !== c.id)} lockParent={c._count.children > 0} />
                      <div className="sm:col-span-2"><button className="btn-primary">Save category</button></div>
                    </ActionForm>
                  </CategoryRow>
                );
              })}
            </ol>
          )}
        </section>

        <section className="card p-5 xl:sticky xl:top-24" aria-labelledby="cat-add-h">
          <h2 id="cat-add-h" className="mb-3 font-bold">Add a category</h2>
          <ActionForm action={saveCategory} reset className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
            <CategoryFields id="new" mains={mains} single />
            <div className="sm:col-span-2 xl:col-span-1"><button className="btn-primary w-full sm:w-auto xl:w-full">Add category</button></div>
          </ActionForm>
        </section>
      </div>
    </div>
  );
}

function CategoryFields({ id, name, slug, description, parentId = null, mains, lockParent = false, single = false }: {
  id: string; name?: string; slug?: string; description?: string | null;
  parentId?: string | null; mains: { id: string; name: string }[]; lockParent?: boolean; single?: boolean;
}) {
  // Wide fields span both columns; in the Add form beside the list (wide screens) it is one column, so they span one.
  const wide = single ? "sm:col-span-2 xl:col-span-1" : "sm:col-span-2";
  return (
    <>
      <div className={wide}>
        <label className="label" htmlFor={`parent-${id}`}>Main category</label>
        <select id={`parent-${id}`} name="parentId" defaultValue={parentId ?? ""} className="input" disabled={lockParent} aria-describedby={`parent-help-${id}`}>
          <option value="">None: this is a main category</option>
          {mains.map((m) => <option key={m.id} value={m.id}>Inside {m.name}</option>)}
        </select>
        {lockParent && <input type="hidden" name="parentId" value="" />}
        <p id={`parent-help-${id}`} className="mt-1 text-xs text-ink-soft">{lockParent ? "It has sub-categories, so it stays a main category." : "Choose a main category to make this a sub-category (one level deep)."}</p>
      </div>
      <div><label className="label" htmlFor={`name-${id}`}>Name</label><input id={`name-${id}`} name="name" defaultValue={name} className="input" required minLength={2} maxLength={60} placeholder="Millet noodles" /></div>
      <div>
        <label className="label" htmlFor={`slug-${id}`}>URL slug</label>
        <input id={`slug-${id}`} name="slug" defaultValue={slug} className="input font-mono" required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={60} placeholder="millet-noodles" aria-describedby={`slug-help-${id}`} />
        <p id={`slug-help-${id}`} className="mt-1 text-xs text-ink-soft">Lowercase letters, numbers and hyphens.{slug ? " Changing it breaks old links to this category." : ""}</p>
      </div>
      <div className={wide}><label className="label" htmlFor={`desc-${id}`}>Description (optional, used for search engines)</label><textarea id={`desc-${id}`} name="description" defaultValue={description ?? ""} className="input min-h-16" maxLength={300} /></div>
    </>
  );
}
