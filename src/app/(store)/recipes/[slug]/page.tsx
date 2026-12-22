import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getPublished, relatedArticles, splitList, lines, isoDuration, totalMinutes } from "@/lib/content/articles";
import { minutesText, recipeTag } from "@/components/product/recipeText";
import { getT, getLocale } from "@/i18n/server";
import { localeAlternates, ogLocale } from "@/i18n/seo";
import { formatDate } from "@/i18n/format";
import { HTML_LANG } from "@/i18n/config";
import { renderMarkdown, renderInline, markdownToText } from "@/lib/core/markdown";
import { cardsByIds } from "@/lib/catalog/catalog";
import { ArticleCover } from "@/components/product/ArticleCover";
import { RecipeCard } from "@/components/product/RecipeCard";
import { JsonLd, breadcrumbLd, absUrl } from "@/components/JsonLd";
import { Sparkle } from "@/components/story/Scenery";
import { siteUrl, BRAND } from "@/lib/core/site";
import { IngredientChecklist, ShareButtons, ShopRecipe, ViewCounter } from "./RecipeClient";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

const FALLBACK_IMAGE = "/story/kingdom.webp";

const describe = (a: { excerpt: string | null; seoDesc: string | null; body: string }) => a.seoDesc || a.excerpt || markdownToText(a.body, 160);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const a = await getPublished((await params).slug);
  if (!a) return {};
  const locale = await getLocale();
  const title = a.seoTitle || a.title;
  const description = describe(a);
  const image = a.coverImage || FALLBACK_IMAGE;
  return {
    title,
    description,
    alternates: await localeAlternates(`/recipes/${a.slug}`, locale),
    openGraph: {
      type: "article", title, description, url: `/recipes/${a.slug}`, siteName: BRAND, locale: ogLocale(locale),
      images: [{ url: image, alt: a.title }],
      publishedTime: a.publishedAt?.toISOString(), modifiedTime: a.updatedAt.toISOString(),
    },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

/* Print: only the recipe itself (no header, footer, cart, share buttons or shop cards). */
const PRINT_CSS = `@media print {
  #top > :not(main) { display: none !important; }
  .print-hide { display: none !important; }
  .storybook-card { box-shadow: none !important; border: 0 !important; }
  body, .theme-organic { background: #fff !important; }
  a { text-decoration: none !important; color: inherit !important; }
}`;

export default async function RecipePage({ params }: Props) {
  const a = await getPublished((await params).slug);
  if (!a) notFound();
  const isRecipe = a.kind === "RECIPE";
  const [cards, related, t, locale] = await Promise.all([cardsByIds(splitList(a.productIds)), relatedArticles(a), getT(), getLocale()]);
  const inLanguage = HTML_LANG[locale];
  const ingredients = isRecipe ? lines(a.ingredients) : [];
  const steps = isRecipe ? lines(a.steps).map((s) => s.replace(/^\d{1,2}[.)]\s+/, "")) : [];
  const tags = splitList(a.tags);
  const base = siteUrl();
  const url = `${base}/recipes/${a.slug}`;
  const image = absUrl(base, a.coverImage || FALLBACK_IMAGE);
  const description = describe(a);
  const org = { "@type": "Organization", name: BRAND, url: `${base}/` };

  const ld = isRecipe
    ? {
        "@context": "https://schema.org",
        "@type": "Recipe",
        inLanguage,
        name: a.title,
        image: [image],
        description,
        url,
        author: org,
        datePublished: a.publishedAt?.toISOString(),
        ...(isoDuration(a.prepMinutes) ? { prepTime: isoDuration(a.prepMinutes) } : {}),
        ...(isoDuration(a.cookMinutes) ? { cookTime: isoDuration(a.cookMinutes) } : {}),
        ...(isoDuration(totalMinutes(a)) ? { totalTime: isoDuration(totalMinutes(a)) } : {}),
        ...(a.serves ? { recipeYield: t("recipes.detail.servings", { count: a.serves }) } : {}),
        ...(tags.length ? { keywords: tags.map((tg) => recipeTag(t, tg)).join(", ") } : {}),
        recipeCuisine: "Indian",
        recipeIngredient: ingredients,
        recipeInstructions: steps.map((s, i) => ({ "@type": "HowToStep", position: i + 1, text: markdownToText(s, 1000) })),
      }
    : {
        "@context": "https://schema.org",
        "@type": "BlogPosting",
        inLanguage,
        headline: a.title.slice(0, 110),
        image: [image],
        description,
        url,
        mainEntityOfPage: { "@type": "WebPage", "@id": url },
        author: org,
        publisher: { ...org, logo: { "@type": "ImageObject", url: `${base}/brand/nutri-foodzee-logo.png` } },
        datePublished: a.publishedAt?.toISOString(),
        dateModified: a.updatedAt.toISOString(),
        ...(tags.length ? { keywords: tags.map((tg) => recipeTag(t, tg)).join(", ") } : {}),
      };
  const crumbs = breadcrumbLd(base, [[t("common.home"), "/"], [t("recipes.list.crumb"), "/recipes"], [a.title, `/recipes/${a.slug}`]]);
  const prep = minutesText(t, a.prepMinutes);
  const cook = minutesText(t, a.cookMinutes);
  const total = minutesText(t, totalMinutes(a));

  return (
    <article className="wrap grid gap-10 py-8 sm:py-12">
      <style>{PRINT_CSS}</style>
      <JsonLd data={ld} />
      <JsonLd data={crumbs} />
      <ViewCounter slug={a.slug} />
      <nav aria-label={t("recipes.list.breadcrumb")} className="print-hide text-sm text-ink-soft">
        <Link href="/" className="hover:text-leaf-700">{t("common.home")}</Link> / <Link href="/recipes" className="hover:text-leaf-700">{t("recipes.list.crumb")}</Link> / <span className="text-ink">{a.title}</span>
      </nav>

      <header className="grid items-center gap-6 md:grid-cols-[1.1fr_1fr] md:gap-10">
        <div className="overflow-hidden rounded-[32px] border-4 border-white shadow-[0_20px_40px_-24px_rgba(58,39,23,.6)] print:hidden">
          <div className="aspect-[4/3]"><ArticleCover title={a.title} slug={a.slug} cover={a.coverImage} kind={a.kind} priority /></div>
        </div>
        <div className="grid content-center gap-4">
          <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-[.22em] text-grain-700">
            <Sparkle className="h-3 w-3 print:hidden" color="#d4931a" /> {t(isRecipe ? "recipes.detail.kickerRecipe" : "recipes.detail.kickerArticle")}
          </span>
          <h1 className="text-4xl leading-tight sm:text-5xl">{a.title}</h1>
          {a.excerpt && <p className="text-lg font-semibold text-ink-soft">{a.excerpt}</p>}
          {isRecipe && (prep || cook || a.serves) && (
            <dl className="flex flex-wrap gap-2">
              {prep && <Meta label={t("recipes.detail.prep")} value={prep} tone="bg-mint-100" />}
              {cook && <Meta label={t("recipes.detail.cook")} value={cook} tone="bg-candy-100" />}
              {prep && cook && total && <Meta label={t("recipes.detail.total")} value={total} tone="bg-sky-100" />}
              {a.serves ? <Meta label={t("recipes.detail.serves")} value={String(a.serves)} tone="bg-lilac-100" /> : null}
            </dl>
          )}
          {tags.length > 0 && (
            <ul className="print-hide flex flex-wrap gap-2">
              {tags.map((tg) => <li key={tg}><Link href={`/recipes?tag=${encodeURIComponent(tg)}`} className="pill border border-grain-300 bg-grain-50 text-grain-700 hover:bg-grain-100">#{recipeTag(t, tg)}</Link></li>)}
            </ul>
          )}
          <p className="text-xs text-ink-faint">
            {a.author ? `${t("recipes.detail.by", { author: a.author })} · ` : ""}{a.publishedAt ? formatDate(a.publishedAt, locale, { day: "numeric", month: "long", year: "numeric" }) : null}
          </p>
          <ShareButtons url={url} title={a.title} />
        </div>
      </header>

      {isRecipe && (ingredients.length > 0 || steps.length > 0) && (
        <div className="grid gap-6 lg:grid-cols-[1fr_1.6fr]">
          {ingredients.length > 0 && (
            <section aria-labelledby="ing" className="storybook-card h-max p-6 sm:p-7">
              <h2 id="ing" className="mb-3 text-2xl">{t("recipes.detail.ingredients")}</h2>
              <IngredientChecklist items={ingredients} />
            </section>
          )}
          {steps.length > 0 && (
            <section aria-labelledby="steps" className="storybook-card p-6 sm:p-7">
              <h2 id="steps" className="mb-4 text-2xl">{t("recipes.detail.method")}</h2>
              <ol className="grid gap-4">
                {steps.map((s, i) => (
                  <li key={i} className="flex gap-4">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-grain-500 font-display text-lg font-bold text-ink shadow-[0_3px_0_rgb(var(--grain-700)/.8)] print:shadow-none" aria-hidden>{i + 1}</span>
                    <p className="pt-1.5"><span className="sr-only">{t("recipes.detail.step", { n: i + 1 })} </span>{renderInline(s)}</p>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      )}

      {a.body.trim() && (
        <section aria-label={isRecipe ? t("recipes.detail.aboutAria") : undefined} className="mx-auto grid w-full max-w-prose gap-4 text-[17px] leading-relaxed">
          {renderMarkdown(a.body)}
        </section>
      )}

      {cards.length > 0 && (
        <section aria-labelledby="shop" className="print-hide grid gap-4 rounded-[32px] bg-grain-50 p-5 sm:p-8">
          <div className="grid gap-1">
            <h2 id="shop" className="text-2xl sm:text-3xl">{t(isRecipe ? "recipes.detail.shopRecipe" : "recipes.detail.shopStory")}</h2>
            <p className="text-ink-soft">{t("recipes.detail.shopIntro")}</p>
          </div>
          <ShopRecipe cards={cards} />
        </section>
      )}

      {related.length > 0 && (
        <section aria-labelledby="more" className="print-hide grid gap-4">
          <h2 id="more" className="text-2xl sm:text-3xl">{t("recipes.detail.more")}</h2>
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {related.map((r) => <li key={r.id} className="grid"><RecipeCard a={r} /></li>)}
          </ul>
        </section>
      )}
    </article>
  );
}

function Meta({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className={`grid rounded-2xl px-4 py-2 ${tone} print:border print:border-ink/30`}>
      <dt className="text-[11px] font-extrabold uppercase tracking-wider text-ink-soft">{label}</dt>
      <dd className="font-display text-lg font-bold">{value}</dd>
    </div>
  );
}
