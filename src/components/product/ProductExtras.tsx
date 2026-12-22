import Link from "next/link";
import { db } from "@/lib/core/db";
import { currentUser } from "@/lib/auth/auth";
import { articlesForProduct } from "@/lib/content/articles";
import { JsonLd } from "@/components/JsonLd";
import { RecipeCard } from "./RecipeCard";
import { QuestionsClient, type PublicQA } from "./QuestionsClient";
import { getT } from "@/i18n/server";

/**
 * Product page extras, kept in one component so the product page needs a single line:
 *   "Recipes with this product" (published recipes/articles linking this product) and
 *   "Questions & answers" (published, answered questions + "Ask a question").
 */
export async function ProductExtras({ productId, slug, name, preview = false }: { productId: string; slug: string; name: string; preview?: boolean }) {
  const [recipes, rows, me, t] = await Promise.all([
    articlesForProduct(productId),
    db.productQuestion.findMany({
      where: { productId, status: "PUBLISHED", answer: { not: null } },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, askerName: true, question: true, answer: true, answeredAt: true, createdAt: true, helpful: true },
    }),
    currentUser(),
    getT(),
  ]);
  const qas: PublicQA[] = rows
    .filter((r) => r.answer?.trim())
    .map((r) => ({ id: r.id, askerName: r.askerName || t("product.extras.aCustomer"), question: r.question, answer: r.answer!, date: (r.answeredAt ?? r.createdAt).toISOString(), helpful: r.helpful }));
  const faqLd = qas.length
    ? {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: qas.slice(0, 20).map((q) => ({ "@type": "Question", name: q.question, acceptedAnswer: { "@type": "Answer", text: q.answer } })),
      }
    : null;
  const viewer = !me ? "guest" : me.role === "CUSTOMER" ? "customer" : "staff";

  return (
    <>
      {recipes.length > 0 && (
        <section aria-labelledby="recipes-with" className="mt-14 grid gap-5 rounded-[32px] bg-mint-100/60 p-5 sm:p-8">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 id="recipes-with" className="text-2xl font-bold">{t("product.extras.recipesTitle")}</h2>
              <p className="text-sm text-ink-soft">{t("product.extras.recipesIntro", { name })}</p>
            </div>
            <Link href="/recipes" className="text-sm font-bold text-leaf-700 underline">{t("product.extras.allRecipes")}</Link>
          </div>
          <ul className="no-scrollbar -mx-1 flex snap-x gap-4 overflow-x-auto px-1 pb-2">
            {recipes.map((a) => <li key={a.id} className="grid w-[260px] shrink-0 snap-start"><RecipeCard a={a} compact /></li>)}
          </ul>
        </section>
      )}

      <section id="questions" aria-labelledby="qa-h" className="mt-14 grid scroll-mt-28 gap-5">
        {faqLd && !preview && <JsonLd data={faqLd} />}
        <div className="grid gap-1">
          <h2 id="qa-h" className="text-2xl font-bold">{t("product.extras.qaTitle")}</h2>
          <p className="text-sm text-ink-soft">{qas.length ? t("product.extras.answered", { count: qas.length }) : t("product.extras.noQuestions")}</p>
        </div>
        <QuestionsClient productId={productId} slug={slug} items={qas} viewer={viewer} />
      </section>
    </>
  );
}
