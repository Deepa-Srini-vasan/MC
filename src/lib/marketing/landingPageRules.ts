/**
 * Landing pages (pure rules; tested by src/lib/marketing/landingPages.test.ts). A landing page is a standalone page at
 * /pages/<slug> built from the same blocks as the home page (banners, products, offers, reviews, text…),
 * for ads, festivals and campaigns. Staff build them on Admin → Content → Landing pages.
 */

export const LP_LIMITS = { slugMin: 2, slugMax: 60, titleMax: 80, metaTitleMax: 70, metaDescriptionMax: 160, maxPages: 100, maxSections: 30 };
export const LP_BASE = "/pages";
export const landingPath = (slug: string) => `${LP_BASE}/${slug}`;

/** Badge for a page's publishing state (sectionState: live / off / scheduled / ended). */
export const PAGE_STATE = {
  live: { label: "Published", cls: "bg-leaf-100 text-leaf-800" },
  off: { label: "Not published", cls: "bg-line text-ink-soft" },
  scheduled: { label: "Scheduled", cls: "bg-grain-100 text-grain-700" },
  ended: { label: "Ended", cls: "bg-red-50 text-red-800" },
};

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Words that would read as store pages rather than a campaign. */
const RESERVED = new Set(["new", "admin", "api", "edit", "preview", "index", "all", "home"]);

/** "Pongal Millet Sale 2027!" → "pongal-millet-sale-2027". */
export function slugify(text: string): string {
  return text
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, LP_LIMITS.slugMax).replace(/-+$/g, "");
}

/** Why a web address can't be used, or null when it's fine. */
export function slugProblem(slug: string): string | null {
  if (slug.length < LP_LIMITS.slugMin) return "Enter a web address of at least 2 letters or numbers.";
  if (slug.length > LP_LIMITS.slugMax) return `Keep the web address under ${LP_LIMITS.slugMax} characters.`;
  if (!SLUG_RE.test(slug)) return "Use only small letters, numbers and single dashes in the web address, e.g. pongal-sale.";
  if (RESERVED.has(slug)) return `“${slug}” is reserved. Choose another web address.`;
  return null;
}

/** First free slug: base, base-2, base-3… */
export function uniqueSlug(base: string, taken: string[]): string {
  const set = new Set(taken);
  if (!set.has(base)) return base;
  for (let i = 2; ; i++) {
    const suffix = `-${i}`;
    const s = `${base.slice(0, LP_LIMITS.slugMax - suffix.length).replace(/-+$/, "")}${suffix}`;
    if (!set.has(s)) return s;
  }
}

/** The search-result text: the description typed, or the page's first words. */
export function metaDescriptionFor(typed: string | null | undefined, fallbackText: string): string {
  const t = (typed ?? "").trim() || fallbackText.replace(/[#*_>`[\]()]/g, " ").replace(/\s+/g, " ").trim();
  if (t.length <= LP_LIMITS.metaDescriptionMax) return t;
  const cut = t.slice(0, LP_LIMITS.metaDescriptionMax - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 80 ? cut.lastIndexOf(" ") : cut.length)}…`;
}
