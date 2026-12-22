import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/core/db";
import { listProducts, catalogFacets, liveCategoryWhere } from "@/lib/catalog/catalog";
import { attributeFacets } from "@/lib/catalog/attributes";
import { localizeCategories } from "@/lib/core/translate";
import { ProductGrid, filtersFrom, gridParams } from "@/components/ProductGrid";
import { JsonLd, breadcrumbLd } from "@/components/JsonLd";
import { siteUrl, BRAND } from "@/lib/core/site";
import { getT, getLocale } from "@/i18n/server";
import { localeAlternates, ogLocale } from "@/i18n/seo";
import { localizedPath } from "@/i18n/config";

const HERO_IMAGE = "/world/bg-1200.webp"; // share preview when there is no product photo

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

/** Main category and the sub-category links to show: a main category's own, or a sub-category's siblings. */
async function categoryFamily(c: { id: string; slug: string; name: string; parentId: string | null }) {
  const mainId = c.parentId ?? c.id;
  const [main, subs] = await Promise.all([
    c.parentId ? db.category.findUnique({ where: { id: c.parentId } }).then((m) => (m ? localizeCategories([m]).then((r) => r[0]) : null)) : Promise.resolve(c),
    db.category.findMany({ where: { parentId: mainId, isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, slug: true, name: true } }).then((r) => localizeCategories(r)),
  ]);
  if (!main) return null;
  return { main, parent: c.parentId ? main : null, links: subs.map((s) => ({ slug: s.slug, name: s.name })) };
}

/** The category in the visitor's language (Tamil/Hindi name and description fall back to English). */
async function findCategory(slug: string) {
  if (slug === "all") return null;
  // A switched-off category (or one inside a switched-off main category) is not on the store.
  const c = await db.category.findFirst({ where: { slug, ...liveCategoryWhere } });
  return c ? (await localizeCategories([c]))[0] : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const c = await findCategory(slug);
  if (slug !== "all" && !c) return {};
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const title = c?.name ?? t("catalog.category.allProducts");
  const description = c?.description ?? undefined;
  const path = `/c/${slug}`;
  // Filtered and sorted views (?millet=…&sort=…) all point search engines at the clean category URL.
  return {
    title,
    description,
    alternates: await localeAlternates(path),
    openGraph: { type: "website", title, description, url: localizedPath(path, locale), siteName: BRAND, locale: ogLocale(locale), images: [{ url: HERO_IMAGE }] },
    twitter: { card: "summary_large_image", title, description, images: [HERO_IMAGE] },
  };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const sp = await searchParams;
  const [category, t] = await Promise.all([findCategory(slug), getT()]);
  if (slug !== "all" && !category) notFound();
  const filters = gridParams(sp);
  delete filters.q;
  const locale = await getLocale();
  const [products, facets, attrFacets, family] = await Promise.all([
    listProducts({ category: slug, ...filtersFrom(filters) }), catalogFacets(), attributeFacets(slug, locale, t("product.page.yes")),
    category ? categoryFamily(category) : null,
  ]);
  const parent = family?.parent ?? null;
  const crumbs: [string, string][] = [[t("common.home"), "/"], ...(parent ? [[parent.name, `/c/${parent.slug}`] as [string, string]] : []), [category?.name ?? t("catalog.category.allProducts"), `/c/${slug}`]];
  return (
    <div className="wrap grid gap-6 py-10">
      <JsonLd data={breadcrumbLd(siteUrl(), crumbs)} />
      {parent && (
        <nav aria-label={t("catalog.category.breadcrumb")} className="-mb-4 text-sm text-ink-soft">
          <Link href="/" className="hover:text-leaf-700">{t("common.home")}</Link> / <Link href={`/c/${parent.slug}`} className="hover:text-leaf-700">{parent.name}</Link> / <span className="text-ink">{category?.name}</span>
        </nav>
      )}
      <div className="grid gap-2">
        <h1 className="text-3xl font-bold sm:text-4xl">{category?.name ?? (filters.offer === "1" ? t("catalog.category.offers") : filters.combo ? t("catalog.category.combos") : t("catalog.category.allProducts"))}</h1>
        {category?.description && <p className="max-w-2xl text-ink-soft">{category.description}</p>}
      </div>
      {family && family.links.length > 0 && (
        <nav aria-label={t("catalog.category.subNav")} className="flex flex-wrap gap-2 text-sm">
          {[{ slug: family.main.slug, name: t("catalog.category.allIn", { name: family.main.name }) }, ...family.links].map((l) => {
            const on = l.slug === slug;
            return (
              <Link key={l.slug} href={`/c/${l.slug}`} aria-current={on ? "page" : undefined} className={`border px-3 py-1.5 font-semibold ${on ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white hover:border-leaf-600"}`}>
                {l.name}
              </Link>
            );
          })}
        </nav>
      )}
      <ProductGrid products={products} basePath={`/c/${slug}`} params={filters} millets={facets.millets} tags={facets.tags} attrFacets={attrFacets} />
    </div>
  );
}
