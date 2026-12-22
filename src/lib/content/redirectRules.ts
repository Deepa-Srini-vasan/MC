/**
 * Rules for 301 redirects from the old store (Shopify-style URLs) to this one. Database work is in
 * src/lib/content/redirects.ts; the routes are src/app/(old)/… and the landing-page route for /pages/….
 */

/** The prefixes of the old store's URLs that this store answers with a redirect. */
export const OLD_PREFIXES = ["products", "collections", "blogs", "pages"] as const;

/**
 * Lower-case path, no query string, hash, trailing slash or doubled slashes; percent-decoded.
 * Accepts a full URL ("https://nutrifoodzee.com/products/x?variant=1") or a path. null if unusable.
 */
export function normalisePath(input: string): string | null {
  let s = input.trim();
  if (!s) return null;
  try {
    if (/^https?:\/\//i.test(s)) s = new URL(s).pathname;
  } catch {
    return null;
  }
  s = s.split(/[?#]/)[0];
  try {
    s = decodeURIComponent(s);
  } catch {
    /* keep as typed */
  }
  s = ("/" + s).replace(/\/{2,}/g, "/").replace(/\/+$/, "").toLowerCase();
  if (!s || s === "/") return null;
  if (s.length > 300 || /[\s<>"\\]/.test(s)) return null;
  return s;
}

/** A target must be a path on this store (no other sites: an open redirect would help phishers). */
export function cleanTarget(input: string, siteHost?: string | null): string | null {
  const s = input.trim();
  if (!s) return null;
  let path = s;
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      // A full link is accepted only for this store's own address (SITE_URL); other sites are refused.
      const own = (siteHost ?? "").toLowerCase().replace(/^www\./, "");
      if (!own || u.hostname.toLowerCase().replace(/^www\./, "") !== own) return null;
      path = u.pathname + u.search;
    } catch {
      return null;
    }
  }
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\") || /[\s<>"]/.test(path) || path.length > 300) return null;
  return path;
}

/** Splits one line of a pasted list: "old, new", "old<TAB>new" or "old new". */
export function parseRedirectLine(line: string, siteHost?: string | null): { from: string; to: string } | { error: string } | null {
  const t = line.trim();
  if (!t || t.startsWith("#")) return null;
  const parts = t.split(/\s*[,\t]\s*|\s+/).filter(Boolean);
  if (parts.length !== 2) return { error: `“${t.slice(0, 60)}” should be: old address, new address` };
  const from = normalisePath(parts[0]);
  const to = cleanTarget(parts[1], siteHost);
  if (!from) return { error: `“${parts[0]}” isn't a usable old address` };
  if (!to) return { error: `“${parts[1]}” must be a page on this store, like /p/ragi-noodles (a full link only with this store's own address)` };
  if (normalisePath(to) === from) return { error: `“${parts[0]}” would redirect to itself` };
  return { from, to };
}

/** What a Shopify-style path most likely is on this store, by slug, when no redirect was set up for it. */
export type Guess = { kind: "product" | "category" | "article"; slug: string } | { kind: "all" } | null;

export function guessFromOldPath(path: string): Guess {
  const seg = path.split("/").filter(Boolean);
  const [root] = seg;
  if (root === "products" && seg[1]) return { kind: "product", slug: seg[1] };
  if (root === "collections") {
    // /collections/<c>/products/<p> is a product shown inside a collection.
    if (seg[2] === "products" && seg[3]) return { kind: "product", slug: seg[3] };
    if (!seg[1] || seg[1] === "all" || seg[1] === "frontpage") return { kind: "all" };
    return { kind: "category", slug: seg[1] };
  }
  if (root === "blogs" && seg[2]) return { kind: "article", slug: seg[2] };
  return null;
}
