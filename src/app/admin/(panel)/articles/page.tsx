import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { db, ci } from "@/lib/core/db";
import { KIND_LABEL, splitList } from "@/lib/content/articles";
import { ArticleCover } from "@/components/product/ArticleCover";
import { pageGuard } from "../guard";
import { ActionForm } from "../products/ActionForm";
import { Icon } from "../icons";
import { deleteArticle, setArticleStatus } from "../../articleActions";

export const metadata = { title: "Recipes & blog" };

type SP = Promise<{ q?: string; status?: string; kind?: string; deleted?: string }>;

export default async function Articles({ searchParams }: { searchParams: SP }) {
  await pageGuard("products");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 80);
  const status = ["DRAFT", "PUBLISHED"].includes(sp.status ?? "") ? sp.status! : "";
  const kind = ["RECIPE", "ARTICLE"].includes(sp.kind ?? "") ? sp.kind! : "";
  const where: Prisma.ArticleWhereInput = {
    ...(status ? { status } : {}),
    ...(kind ? { kind } : {}),
    ...(q ? { OR: [{ title: ci(q) }, { slug: ci(q) }, { tags: ci(q) }] } : {}),
  };
  const [articles, counts] = await Promise.all([
    db.article.findMany({ where, orderBy: [{ updatedAt: "desc" }], take: 200 }),
    db.article.groupBy({ by: ["status"], _count: true }),
  ]);
  const count = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;

  return (
    <div className="grid max-w-5xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Recipes & blog</h1>
          <p className="text-sm text-ink-soft">
            Recipes and articles on the store at <Link href="/recipes" className="text-leaf-700 underline" target="_blank">/recipes</Link>. Link products to show “Shop this recipe” and “Recipes with this product”.
          </p>
        </div>
        <Link href="/admin/articles/new" className="btn-primary">New recipe or article</Link>
      </div>
      {sp.deleted && <p role="status" className="text-sm text-leaf-700">Deleted.</p>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="card flex items-center gap-3 p-4"><span className="clay h-10 w-10 bg-[#d9f7ec] text-leaf-800"><Icon name="check" /></span><div><p className="tnum text-xl font-extrabold">{count("PUBLISHED")}</p><p className="text-xs text-ink-soft">Published</p></div></div>
        <div className="card flex items-center gap-3 p-4"><span className="clay h-10 w-10 bg-[#fff1c9] text-grain-700"><Icon name="clock" /></span><div><p className="tnum text-xl font-extrabold">{count("DRAFT")}</p><p className="text-xs text-ink-soft">Drafts</p></div></div>
      </div>

      <form method="get" className="card grid gap-3 p-4 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end" role="search" aria-label="Filter recipes and articles">
        <div><label className="label" htmlFor="aq">Search title, address or tag</label><input id="aq" name="q" type="search" defaultValue={q} className="input" placeholder="e.g. dosa" /></div>
        <div>
          <label className="label" htmlFor="as">Status</label>
          <select id="as" name="status" defaultValue={status} className="input">
            <option value="">All</option><option value="PUBLISHED">Published</option><option value="DRAFT">Draft</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ak">Type</label>
          <select id="ak" name="kind" defaultValue={kind} className="input">
            <option value="">All</option><option value="RECIPE">Recipes</option><option value="ARTICLE">Articles</option>
          </select>
        </div>
        <button className="btn-ghost">Filter</button>
      </form>

      <ul className="grid gap-3">
        {articles.length === 0 && <li className="card p-5 text-sm text-ink-soft">{q || status || kind ? "Nothing matches these filters." : "No recipes or articles yet. Create the first one."}</li>}
        {articles.map((a) => {
          const live = a.status === "PUBLISHED";
          const products = splitList(a.productIds).length;
          return (
            <li key={a.id} className="card flex flex-wrap items-center gap-4 p-3 sm:flex-nowrap">
              <div className="h-16 w-20 shrink-0 overflow-hidden rounded-xl"><ArticleCover title={a.title} slug={a.slug} cover={a.coverImage} kind={a.kind} /></div>
              <div className="grid min-w-0 flex-1 gap-1">
                <p className="flex flex-wrap items-center gap-2">
                  <Link href={`/admin/articles/${a.id}`} className="font-bold hover:text-leaf-700">{a.title}</Link>
                  <span className={`pill ${live ? "bg-leaf-50 text-leaf-800" : "bg-grain-50 text-grain-700"}`}>{live ? "Published" : "Draft"}</span>
                  <span className="pill bg-[#efe8ff] text-[#4b3a8a]">{KIND_LABEL[a.kind] ?? a.kind}</span>
                </p>
                <p className="truncate text-xs text-ink-soft">
                  /recipes/{a.slug} · {products} linked product{products === 1 ? "" : "s"} · <span className="tnum">{a.views}</span> views · updated {a.updatedAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link href={`/admin/articles/${a.id}`} className="btn-ghost py-1.5">Edit</Link>
                {live && <Link href={`/recipes/${a.slug}`} target="_blank" className="btn-ghost py-1.5">View<span className="sr-only"> {a.title} on the store (opens in a new tab)</span></Link>}
                <ActionForm action={setArticleStatus} className="grid gap-1">
                  <input type="hidden" name="id" value={a.id} />
                  <input type="hidden" name="status" value={live ? "DRAFT" : "PUBLISHED"} />
                  <button className={live ? "btn-ghost py-1.5" : "btn-primary py-1.5"} aria-label={`${live ? "Unpublish" : "Publish"} ${a.title}`}>{live ? "Unpublish" : "Publish"}</button>
                </ActionForm>
                <ActionForm action={deleteArticle} confirm={`Delete “${a.title}”? This can't be undone.`} className="grid gap-1">
                  <input type="hidden" name="id" value={a.id} />
                  <button className="btn-ghost py-1.5 text-red-700 hover:border-red-400" aria-label={`Delete ${a.title}`}>Delete</button>
                </ActionForm>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
