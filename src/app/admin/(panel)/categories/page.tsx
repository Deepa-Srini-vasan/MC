import Link from "next/link";
import { db } from "@/lib/db";
import { treeOrder } from "@/lib/categoryTree";
import { pageGuard } from "../guard";
import { ActionForm } from "../products/ActionForm";
import { saveCategory, moveCategory, deleteCategory } from "../../catalogActions";

export const metadata = { title: "Categories" };

export default async function Categories() {
  await pageGuard("products");
  const rows = await db.category.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: { _count: { select: { products: true, children: true } }, products: { where: { isActive: true }, select: { id: true } } },
  });
  const categories = treeOrder(rows);
  const mains = categories.filter((c) => c.depth === 0);
  // Position among siblings, for the ↑ ↓ buttons.
  const siblings = (c: (typeof categories)[number]) => categories.filter((x) => x.depth === c.depth && (c.depth === 0 || x.parentId === c.parentId));
  return (
    <div className="grid max-w-4xl gap-6">
      <div>
        <Link href="/admin/products" className="text-sm text-ink-soft hover:underline">← Products</Link>
        <h1 className="text-2xl font-bold">Categories</h1>
        <p className="text-sm text-ink-soft">
          Shown in this order in the store menu and on the home page. Each category has its own page at /c/<i>slug</i>.
          Sub-categories sit under a main category: the main category&rsquo;s page shows their products too, with links to each sub-category, and only main categories appear in the top menu.
        </p>
      </div>

      <ol className="grid gap-3">
        {categories.length === 0 && <li className="card p-5 text-sm text-ink-soft">No categories yet. Add the first one below.</li>}
        {categories.map((c) => {
          const sib = siblings(c);
          const i = sib.findIndex((x) => x.id === c.id);
          return (
          <li key={c.id} className={`card grid gap-3 p-4 ${c.depth ? "ml-8 border-l-4 border-l-leaf-100 sm:ml-12" : ""}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="tnum grid h-8 w-8 place-items-center rounded-full bg-leaf-50 text-sm font-bold text-leaf-800" aria-label={`Position ${i + 1}`}>{i + 1}</span>
                <div>
                  <p className="font-semibold">{c.name}{c.depth === 1 && <span className="ml-2 text-xs font-normal text-ink-soft">sub-category</span>}{c._count.children > 0 && <span className="ml-2 text-xs font-normal text-ink-soft">{c._count.children} sub-categor{c._count.children === 1 ? "y" : "ies"}</span>}</p>
                  <p className="text-xs text-ink-soft">
                    <Link href={`/admin/products?category=${c.id}`} className="underline">{c._count.products} product{c._count.products === 1 ? "" : "s"}</Link>
                    {c._count.products > 0 && ` · ${c.products.length} live`} ·{" "}
                    <Link href={`/c/${c.slug}`} target="_blank" className="font-mono text-leaf-700 underline">/c/{c.slug} ↗</Link>
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-start gap-2">
                <ActionForm action={moveCategory} className="flex gap-1">
                  <input type="hidden" name="id" value={c.id} />
                  <button name="dir" value="up" className="btn-ghost px-3" disabled={i === 0} aria-label={`Move ${c.name} up`} title="Move up">↑</button>
                  <button name="dir" value="down" className="btn-ghost px-3" disabled={i === sib.length - 1} aria-label={`Move ${c.name} down`} title="Move down">↓</button>
                </ActionForm>
                {c._count.products === 0 && c._count.children === 0 ? (
                  <ActionForm action={deleteCategory} confirm={`Delete the category “${c.name}”? This can't be undone.`} className="grid gap-1">
                    <input type="hidden" name="id" value={c.id} />
                    <button className="btn-ghost text-red-700 hover:border-red-400">Delete</button>
                  </ActionForm>
                ) : (
                  <span className="max-w-[16rem] self-center text-xs text-ink-soft">{c._count.children ? "To delete, first move or delete its sub-categories." : "To delete, first move its products to another category."}</span>
                )}
              </div>
            </div>
            <details className="group">
              <summary className="cursor-pointer text-sm font-semibold text-leaf-700">Edit name, slug, description and main category</summary>
              <ActionForm action={saveCategory} className="mt-3 grid gap-3 sm:grid-cols-2">
                <input type="hidden" name="id" value={c.id} />
                <CategoryFields id={c.id} name={c.name} slug={c.slug} description={c.description} parentId={c.parentId} mains={mains.filter((m) => m.id !== c.id)} lockParent={c._count.children > 0} />
                <div className="sm:col-span-2"><button className="btn-primary">Save category</button></div>
              </ActionForm>
            </details>
          </li>
          );
        })}
      </ol>

      <section className="card p-5">
        <h2 className="mb-3 font-bold">Add a category</h2>
        <ActionForm action={saveCategory} reset className="grid gap-3 sm:grid-cols-2">
          <CategoryFields id="new" mains={mains} />
          <div className="sm:col-span-2"><button className="btn-primary">Add category</button></div>
        </ActionForm>
      </section>
    </div>
  );
}

function CategoryFields({ id, name, slug, description, parentId = null, mains, lockParent = false }: {
  id: string; name?: string; slug?: string; description?: string | null;
  parentId?: string | null; mains: { id: string; name: string }[]; lockParent?: boolean;
}) {
  return (
    <>
      <div className="sm:col-span-2">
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
      <div className="sm:col-span-2"><label className="label" htmlFor={`desc-${id}`}>Description (optional, used for search engines)</label><textarea id={`desc-${id}`} name="description" defaultValue={description ?? ""} className="input min-h-16" maxLength={300} /></div>
    </>
  );
}
