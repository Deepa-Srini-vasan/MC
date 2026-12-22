import type { Article, Prisma } from "@prisma/client";
import { db, ci } from "@/lib/core/db";
import { localizeArticles, localizeArticle } from "@/lib/core/translate";

/**
 * Recipes & blog (Article model). Storefront pages only ever show PUBLISHED articles whose
 * publishedAt has passed. Tags and linked products are comma-separated columns.
 */

export const KINDS = ["RECIPE", "ARTICLE"] as const;
export type ArticleKind = (typeof KINDS)[number];
export const KIND_LABEL: Record<string, string> = { RECIPE: "Recipe", ARTICLE: "Article" };

/** Uploaded covers are served from here (see src/app/api/media/articles). */
export const COVER_PATH = "/api/media/articles/";
const COVER_FILE_RE = /^\/api\/media\/articles\/([a-f0-9]{32}\.(?:jpg|png|webp))$/;
export const coverFile = (cover: string | null | undefined) => cover?.match(COVER_FILE_RE)?.[1] ?? null;

export const splitList = (s: string | null | undefined) => (s ?? "").split(",").map((x) => x.trim()).filter(Boolean);
export const lines = (s: string | null | undefined) => (s ?? "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);

export function slugify(s: string) {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

export const normTag = (t: string) => slugify(t).slice(0, 30);
export const tagLabel = (t: string) => t.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());

/** "PT1H5M" for 65 minutes (schema.org durations). */
export function isoDuration(min: number | null | undefined) {
  if (!min || min <= 0) return undefined;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `PT${h ? `${h}H` : ""}${m ? `${m}M` : ""}`;
}

export function minutesLabel(min: number | null | undefined) {
  if (!min || min <= 0) return null;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} hr${m ? ` ${m} min` : ""}` : `${m} min`;
}

export const totalMinutes = (a: Pick<Article, "prepMinutes" | "cookMinutes">) => (a.prepMinutes ?? 0) + (a.cookMinutes ?? 0);

export function publishedWhere(now = new Date()): Prisma.ArticleWhereInput {
  return { status: "PUBLISHED", publishedAt: { lte: now } };
}

/** Matches one value in a comma-separated column exactly. */
export function listHas(field: "tags" | "productIds", v: string): Prisma.ArticleWhereInput {
  return { OR: [{ [field]: v }, { [field]: { startsWith: `${v},` } }, { [field]: { endsWith: `,${v}` } }, { [field]: { contains: `,${v},` } }] };
}

export type ArticleListItem = Pick<
  Article,
  "id" | "slug" | "kind" | "title" | "excerpt" | "coverImage" | "tags" | "prepMinutes" | "cookMinutes" | "serves" | "publishedAt"
>;
const listSelect = {
  id: true, slug: true, kind: true, title: true, excerpt: true, coverImage: true, tags: true, prepMinutes: true, cookMinutes: true, serves: true, publishedAt: true,
} satisfies Prisma.ArticleSelect;

export async function listPublished(f: { kind?: string; tag?: string; q?: string; take?: number } = {}) {
  const and: Prisma.ArticleWhereInput[] = [publishedWhere()];
  if (f.kind && (KINDS as readonly string[]).includes(f.kind)) and.push({ kind: f.kind });
  if (f.tag) and.push(listHas("tags", normTag(f.tag)));
  const q = f.q?.trim().slice(0, 80);
  if (q) and.push({ OR: [{ title: ci(q) }, { excerpt: ci(q) }, { tags: ci(normTag(q) || q) }, { ingredients: ci(q) }] });
  return localizeArticles(await db.article.findMany({ where: { AND: and }, select: listSelect, orderBy: { publishedAt: "desc" }, take: f.take ?? 60 }));
}

/** All tags used by published articles, most used first. */
export async function publishedTags(limit = 12) {
  const rows = await db.article.findMany({ where: publishedWhere(), select: { tags: true } });
  const count = new Map<string, number>();
  for (const r of rows) for (const t of splitList(r.tags)) count.set(t, (count.get(t) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([t]) => t);
}

/** One published article, in the visitor's language where translated (Admin → Translations). */
export async function getPublished(slug: string) {
  const a = await db.article.findFirst({ where: { slug, ...publishedWhere() } });
  return a ? localizeArticle(a) : null;
}

/** Other published articles sharing a tag or a product, newest first; topped up with the latest. */
export async function relatedArticles(a: Pick<Article, "id" | "tags" | "productIds">, take = 3) {
  const or = [...splitList(a.tags).map((t) => listHas("tags", t)), ...splitList(a.productIds).map((p) => listHas("productIds", p))];
  const near = or.length
    ? await db.article.findMany({ where: { AND: [publishedWhere(), { id: { not: a.id } }, { OR: or }] }, select: listSelect, orderBy: { publishedAt: "desc" }, take })
    : [];
  if (near.length >= take) return localizeArticles(near);
  const more = await db.article.findMany({
    where: { AND: [publishedWhere(), { id: { notIn: [a.id, ...near.map((n) => n.id)] } }] },
    select: listSelect, orderBy: { publishedAt: "desc" }, take: take - near.length,
  });
  return localizeArticles([...near, ...more]);
}

/** Published recipes/articles that link to this product ("Recipes with this product"). */
export async function articlesForProduct(productId: string, take = 6) {
  return localizeArticles(await db.article.findMany({ where: { AND: [publishedWhere(), listHas("productIds", productId)] }, select: listSelect, orderBy: { publishedAt: "desc" }, take }));
}

/** Known crawlers and link-preview bots: their visits don't count as views. */
export const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|discord|lighthouse|headless|curl|wget|python|httpclient|axios|node-fetch/i;
