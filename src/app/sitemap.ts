import type { MetadataRoute } from "next";
import { db } from "@/lib/core/db";
import { liveCategoryWhere, visibleProductWhere } from "@/lib/catalog/catalog";
import { siteUrl } from "@/lib/core/site";
import { landingPath } from "@/lib/marketing/landingPageRules";
import { publishedWhere } from "@/lib/content/articles";
import { HTML_LANG, SHOWN_LOCALES, localizedPath } from "@/i18n/config";

// Built per request so scheduled products appear/disappear on time.
export const dynamic = "force-dynamic";

const POLICY_SLUGS = ["shipping", "returns", "privacy", "terms"];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const now = new Date();
  const [products, categories, articles, landing] = await Promise.all([
    db.product.findMany({ where: visibleProductWhere(), select: { slug: true, updatedAt: true, categoryId: true }, orderBy: { name: "asc" } }),
    db.category.findMany({ where: liveCategoryWhere, orderBy: { sortOrder: "asc" }, select: { id: true, slug: true, parentId: true } }),
    db.article.findMany({ where: publishedWhere(), select: { slug: true, updatedAt: true }, orderBy: { publishedAt: "desc" } }),
    // Published landing pages inside their dates, unless hidden from Google.
    db.landingPage.findMany({
      where: { isActive: true, noIndex: false, AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }] },
      select: { slug: true, updatedAt: true },
    }),
  ]);
  const newest = new Map<string, Date>();
  const parentOf = new Map(categories.map((c) => [c.id, c.parentId]));
  const bump = (id: string, d: Date) => { if (!newest.get(id) || newest.get(id)! < d) newest.set(id, d); };
  // A main category's page lists its sub-categories' products too.
  for (const p of products) { bump(p.categoryId, p.updatedAt); const parent = parentOf.get(p.categoryId); if (parent) bump(parent, p.updatedAt); }
  const latest = products.reduce<Date | undefined>((m, p) => (!m || p.updatedAt > m ? p.updatedAt : m), undefined);

  const pages: MetadataRoute.Sitemap = [
    { url: `${base}/`, lastModified: latest, changeFrequency: "daily", priority: 1 },
    { url: `${base}/c/all`, lastModified: latest, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/faq`, changeFrequency: "monthly", priority: 0.4 },
    // Only categories with something on sale.
    ...categories.filter((c) => newest.has(c.id)).map((c) => ({ url: `${base}/c/${c.slug}`, lastModified: newest.get(c.id), changeFrequency: "weekly" as const, priority: 0.8 })),
    ...products.map((p) => ({ url: `${base}/p/${p.slug}`, lastModified: p.updatedAt, changeFrequency: "weekly" as const, priority: 0.7 })),
    ...(articles.length
      ? [
          { url: `${base}/recipes`, lastModified: articles.reduce<Date>((m, a) => (a.updatedAt > m ? a.updatedAt : m), articles[0].updatedAt), changeFrequency: "weekly" as const, priority: 0.6 },
          ...articles.map((a) => ({ url: `${base}/recipes/${a.slug}`, lastModified: a.updatedAt, changeFrequency: "monthly" as const, priority: 0.5 })),
        ]
      : []),
    ...landing.map((l) => ({ url: `${base}${landingPath(l.slug)}`, lastModified: l.updatedAt, changeFrequency: "weekly" as const, priority: 0.6 })),
    { url: `${base}/business`, changeFrequency: "monthly", priority: 0.5 },
    ...POLICY_SLUGS.map((s) => ({ url: `${base}/policies/${s}`, changeFrequency: "yearly" as const, priority: 0.2 })),
  ];

  // Every page in each shown language (English, Tamil /ta/…), each listing the others as hreflang alternates.
  return pages.flatMap((p) => {
    const path = p.url.slice(base.length) || "/";
    const languages: Record<string, string> = Object.fromEntries(SHOWN_LOCALES.map((l) => [HTML_LANG[l], `${base}${localizedPath(path, l)}`]));
    languages["x-default"] = `${base}${path}`;
    return SHOWN_LOCALES.map((l) => ({ ...p, url: `${base}${localizedPath(path, l)}`, alternates: { languages } }));
  });
}
