import Link from "next/link";
import { pickerAssets } from "@/lib/content/media";
import { pageGuard } from "../../guard";
import { ArticleForm } from "../ArticleForm";
import { linkableProducts } from "../data";

export const metadata = { title: "New recipe or article" };

export default async function NewArticle({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  await pageGuard("products");
  const kind = (await searchParams).kind === "ARTICLE" ? "ARTICLE" : "RECIPE";
  const products = await linkableProducts();
  return (
    <div className="grid max-w-5xl gap-6">
      <div>
        <Link href="/admin/articles" className="text-sm text-leaf-700 underline">← Recipes & blog</Link>
        <h1 className="page-title">New recipe or article</h1>
      </div>
      <ArticleForm
        library={await pickerAssets()}
        products={products}
        initial={{
          kind, title: "", slug: "", excerpt: "", coverImage: "", tags: "", productIds: [], prepMinutes: "", cookMinutes: "", serves: "",
          ingredients: "", steps: "", body: "", author: "", seoTitle: "", seoDesc: "", status: "DRAFT",
        }}
      />
    </div>
  );
}
