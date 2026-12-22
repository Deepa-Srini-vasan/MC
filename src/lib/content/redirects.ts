import { db } from "@/lib/core/db";
import { guessFromOldPath, normalisePath } from "@/lib/content/redirectRules";

/**
 * Where an old store URL should go: a redirect set up in Admin → Redirects first, then the product,
 * category or article with the same slug. `permanent` is false for the "nothing matched" fallback,
 * so search engines don't remember a guess.
 */
export async function resolveOldPath(rawPath: string): Promise<{ to: string; permanent: boolean } | null> {
  const path = normalisePath(rawPath);
  if (!path) return null;
  const saved = await db.redirect.findUnique({ where: { fromPath: path } });
  if (saved) {
    await db.redirect.update({ where: { id: saved.id }, data: { hits: { increment: 1 }, lastHitAt: new Date() } }).catch(() => {});
    return { to: saved.toPath, permanent: true };
  }
  const g = guessFromOldPath(path);
  if (!g) return null;
  if (g.kind === "all") return { to: "/c/all", permanent: true };
  if (g.kind === "product") {
    const p = await db.product.findUnique({ where: { slug: g.slug }, select: { slug: true, isActive: true } });
    if (p?.isActive) return { to: `/p/${p.slug}`, permanent: true };
    return { to: `/search?q=${encodeURIComponent(g.slug.replace(/-/g, " "))}`, permanent: false };
  }
  if (g.kind === "category") {
    const c = await db.category.findUnique({ where: { slug: g.slug }, select: { slug: true } });
    return c ? { to: `/c/${c.slug}`, permanent: true } : { to: "/c/all", permanent: false };
  }
  const a = await db.article.findUnique({ where: { slug: g.slug }, select: { slug: true, status: true } });
  return a?.status === "PUBLISHED" ? { to: `/recipes/${a.slug}`, permanent: true } : { to: "/recipes", permanent: false };
}

/** Response for a route that only exists to forward the old store's URLs (/products, /collections, /blogs). */
export async function oldStoreRedirect(req: Request, fallback: string) {
  const url = new URL(req.url);
  const hit = await resolveOldPath(url.pathname).catch(() => null);
  const to = hit?.to ?? fallback;
  return new Response(null, { status: hit?.permanent ? 301 : 302, headers: { Location: to, // relative, so it works behind a proxy whatever host the app sees
     "Cache-Control": hit?.permanent ? "public, max-age=3600" : "no-store" } });
}
