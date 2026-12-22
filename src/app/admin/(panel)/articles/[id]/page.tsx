import Link from "next/link";
import { pickerAssets } from "@/lib/content/media";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { splitList } from "@/lib/content/articles";
import { pageGuard } from "../../guard";
import { ActionForm } from "../../products/ActionForm";
import { ArticleForm } from "../ArticleForm";
import { linkableProducts } from "../data";
import { deleteArticle } from "../../../articleActions";

export const metadata = { title: "Edit recipe or article" };

export default async function EditArticle({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  await pageGuard("products");
  const a = await db.article.findUnique({ where: { id: (await params).id } });
  if (!a) notFound();
  const [products, { created }] = await Promise.all([linkableProducts(a.productIds), searchParams]);
  const n = (v: number | null) => (v == null ? "" : String(v));
  return (
    <div className="grid max-w-5xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/admin/articles" className="text-sm text-leaf-700 underline">← Recipes & blog</Link>
          <h1 className="page-title">{a.title}</h1>
          <p className="text-xs text-ink-soft"><span className="tnum">{a.views}</span> views · created {a.createdAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}{a.publishedAt ? ` · first published ${a.publishedAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}` : ""}</p>
        </div>
        <ActionForm action={deleteArticle} confirm={`Delete “${a.title}”? This can't be undone.`} className="grid max-w-xs gap-1">
          <input type="hidden" name="id" value={a.id} />
          <button className="btn-ghost text-red-700">Delete</button>
        </ActionForm>
      </div>
      {created && <p role="status" className="rounded-xl bg-leaf-50 px-4 py-2 text-sm font-semibold text-leaf-800">Saved as {a.status === "PUBLISHED" ? "published" : "a draft"}.</p>}
      <ArticleForm
        library={await pickerAssets()}
        products={products}
        initial={{
          id: a.id, kind: a.kind, title: a.title, slug: a.slug, excerpt: a.excerpt ?? "", coverImage: a.coverImage ?? "", tags: splitList(a.tags).join(", "),
          productIds: splitList(a.productIds), prepMinutes: n(a.prepMinutes), cookMinutes: n(a.cookMinutes), serves: n(a.serves),
          ingredients: a.ingredients ?? "", steps: a.steps ?? "", body: a.body, author: a.author ?? "", seoTitle: a.seoTitle ?? "", seoDesc: a.seoDesc ?? "", status: a.status,
        }}
      />
    </div>
  );
}
