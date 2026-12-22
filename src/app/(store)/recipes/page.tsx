import Link from "next/link";
import type { Metadata } from "next";
import { listPublished, publishedTags, normTag } from "@/lib/content/articles";
import { recipeTag } from "@/components/product/recipeText";
import { getT, getLocale } from "@/i18n/server";
import { localeAlternates, ogLocale } from "@/i18n/seo";
import { RecipeCard } from "@/components/product/RecipeCard";
import { Sparkle } from "@/components/story/Scenery";
import { JsonLd, breadcrumbLd } from "@/components/JsonLd";
import { siteUrl, BRAND } from "@/lib/core/site";

export const dynamic = "force-dynamic";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export async function generateMetadata({ searchParams }: { searchParams: SP }): Promise<Metadata> {
  const sp = await searchParams;
  const filtered = !!(one(sp.q) || one(sp.tag) || one(sp.kind));
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const title = t("recipes.list.metaTitle");
  const description = t("recipes.list.metaDesc");
  return {
    title,
    description,
    alternates: await localeAlternates("/recipes", locale),
    openGraph: { type: "website", title, description, url: "/recipes", siteName: BRAND, locale: ogLocale(locale), images: [{ url: "/story/kingdom.webp", alt: t("recipes.list.ogAlt") }] },
    // Filtered/search views are thin duplicates of the main list.
    ...(filtered ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function RecipesPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const kind = ["RECIPE", "ARTICLE"].includes(one(sp.kind)) ? one(sp.kind) : "";
  const tag = normTag(one(sp.tag));
  const q = one(sp.q).trim().slice(0, 80);
  const [items, tags, t] = await Promise.all([listPublished({ kind, tag, q }), publishedTags(), getT()]);

  const href = (p: { kind?: string; tag?: string; q?: string }) => {
    const u = new URLSearchParams();
    const k = p.kind ?? kind;
    const t = p.tag ?? tag;
    const s0 = p.q ?? q;
    if (k) u.set("kind", k);
    if (t) u.set("tag", t);
    if (s0) u.set("q", s0);
    const s = u.toString();
    return s ? `/recipes?${s}` : "/recipes";
  };
  const chip = (active: boolean) =>
    `whitespace-nowrap rounded-[3px] border px-4 py-1.5 text-sm font-medium transition-colors ${active ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white text-ink hover:border-leaf-700"}`;

  return (
    <div className="wrap grid gap-8 py-8 sm:py-12">
      <JsonLd data={breadcrumbLd(siteUrl(), [[t("common.home"), "/"], [t("recipes.list.crumb"), "/recipes"]])} />
      <nav aria-label={t("recipes.list.breadcrumb")} className="text-sm text-ink-soft">
        <Link href="/" className="hover:text-leaf-700">{t("common.home")}</Link> / <span className="text-ink">{t("recipes.list.crumb")}</span>
      </nav>

      <header className="storybook-card grid justify-items-center gap-3 px-6 py-8 text-center sm:px-12">
        <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-[.22em] text-grain-700">
          <Sparkle className="h-3 w-3" color="#d4931a" /> {t("recipes.list.kicker")} <Sparkle className="h-3 w-3" color="#d4931a" />
        </span>
        <h1 className="text-4xl sm:text-5xl">{t("recipes.list.title")}</h1>
        <p className="max-w-xl font-semibold text-ink-soft">{t("recipes.list.intro")}</p>
        <form action="/recipes" method="get" role="search" className="mt-2 flex w-full max-w-md gap-2">
          {kind && <input type="hidden" name="kind" value={kind} />}
          {tag && <input type="hidden" name="tag" value={tag} />}
          <label htmlFor="recipe-q" className="sr-only">{t("recipes.list.searchLabel")}</label>
          <input id="recipe-q" name="q" defaultValue={q} maxLength={80} placeholder={t("recipes.list.searchPh")} className="input min-w-0 flex-1" />
          <button className="btn-primary shrink-0">{t("common.search")}</button>
        </form>
      </header>

      <nav aria-label={t("recipes.list.filterAria")} className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        <Link href={href({ kind: "", tag: "" })} className={chip(!kind && !tag)} aria-current={!kind && !tag ? "page" : undefined}>{t("recipes.list.all")}</Link>
        <Link href={href({ kind: "RECIPE" })} className={chip(kind === "RECIPE")} aria-current={kind === "RECIPE" ? "page" : undefined}>{t("recipes.list.recipes")}</Link>
        <Link href={href({ kind: "ARTICLE" })} className={chip(kind === "ARTICLE")} aria-current={kind === "ARTICLE" ? "page" : undefined}>{t("recipes.list.articles")}</Link>
        {tags.length > 0 && <span className="mx-1 w-px shrink-0 bg-line" aria-hidden />}
        {tags.map((tg) => (
          <Link key={tg} href={href({ tag: tag === tg ? "" : tg })} className={chip(tag === tg)} aria-current={tag === tg ? "page" : undefined}>#{recipeTag(t, tg)}</Link>
        ))}
      </nav>

      {q && <p role="status" className="text-sm text-ink-soft">{t("recipes.list.results", { count: items.length, q })} · <Link href={href({ q: "" })} className="font-bold text-leaf-700 underline">{t("recipes.list.clearSearch")}</Link></p>}

      {items.length === 0 ? (
        <div className="storybook-card grid justify-items-center gap-3 px-6 py-12 text-center">
          <p className="font-display text-2xl">{t("recipes.list.emptyTitle")}</p>
          <p className="text-ink-soft">{t("recipes.list.emptyBody")}</p>
          <Link href="/recipes" className="btn-ghost">{t("recipes.list.seeAll")}</Link>
        </div>
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((a) => <li key={a.id} className="grid"><RecipeCard a={a} /></li>)}
        </ul>
      )}
    </div>
  );
}
