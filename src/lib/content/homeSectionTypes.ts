import { z } from "zod";

/**
 * Browser-safe part of the home page builder: section types, their settings (zod schemas),
 * labels and colour swatches. Shared by the storefront renderer, the admin editor and its
 * live preview. Database code lives in homeSections.ts.
 */

export const SECTION_TYPES = ["BANNER", "PRODUCTS", "CATEGORIES", "FLASH_SALE", "TESTIMONIALS", "RECIPES", "NEWSLETTER", "TEXT", "NEEDS", "REELS"] as const;
export type SectionType = (typeof SECTION_TYPES)[number];

export const SECTION_INFO: Record<SectionType, { label: string; hint: string; icon: string }> = {
  BANNER: { label: "Banner", hint: "Picture, headline and a button. Banners next to each other become a swipeable slider.", icon: "megaphone" },
  PRODUCTS: { label: "Products", hint: "Best sellers, newest, a category, hand-picked products or products on offer.", icon: "box" },
  CATEGORIES: { label: "Categories", hint: "Category tiles linking to each category.", icon: "layers" },
  FLASH_SALE: { label: "Flash sale", hint: "An offer with a live countdown and its products. Hides itself when the offer ends.", icon: "clock" },
  TESTIMONIALS: { label: "Testimonials", hint: "4★ and 5★ customer reviews, or quotes you type in.", icon: "star" },
  RECIPES: { label: "Recipes & articles", hint: "The latest published recipes. Hidden while there are none.", icon: "list" },
  NEWSLETTER: { label: "Join the Club", hint: "Invites visitors to sign in with their phone for offers.", icon: "users" },
  TEXT: { label: "Text", hint: "A heading and a few paragraphs, a card, or a coloured band with a list.", icon: "chat" },
  NEEDS: { label: "Shop by need", hint: "Round tiles such as “For kids” or “High protein”, each opening the matching products.", icon: "layers" },
  REELS: { label: "Instagram reels", hint: "Your Instagram reels as cards that open on Instagram (nothing loads from Instagram until tapped).", icon: "star" },
};

/** Background colours for sections. `hex` is used for the soft fade over banner pictures. */
export const SWATCHES = {
  none: { label: "Page colour", cls: "bg-paper text-ink", hex: "#fbf9f5", dark: false },
  cream: { label: "Warm cream", cls: "bg-grain-100 text-ink", hex: "#faecd0", dark: false },
  candy: { label: "Candy pink", cls: "bg-candy-100 text-ink", hex: "#ffe3ee", dark: false },
  mint: { label: "Mint", cls: "bg-mint-100 text-ink", hex: "#d9f7ec", dark: false },
  sky: { label: "Sky blue", cls: "bg-sky-100 text-ink", hex: "#e4f3ff", dark: false },
  lilac: { label: "Lilac", cls: "bg-lilac-100 text-ink", hex: "#efe8ff", dark: false },
  leaf: { label: "Brand navy", cls: "bg-leaf-800 text-white", hex: "#162b4f", dark: true },
  night: { label: "Night purple", cls: "bg-[#2a2148] text-white", hex: "#2a2148", dark: true },
} as const;
export type Swatch = keyof typeof SWATCHES;
const swatch = z.enum(Object.keys(SWATCHES) as [Swatch, ...Swatch[]]);

/* ---------------- Link and image rules ---------------- */

/** A page on this site ("/c/all"), an anchor on the home page ("#story") or an https address. */
export function isSafeHref(v: string) {
  if (!v) return true;
  if (/^#[a-z0-9][a-z0-9-]{0,39}$/i.test(v)) return true;
  if (v.startsWith("/") && !v.startsWith("//") && !v.includes("\\")) return true;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !!u.hostname;
  } catch {
    return false;
  }
}

/** Uploaded banner (/api/media/banners/…), a picture in /public ("/story/fields.webp") or an https address. */
export function isSafeImage(v: string) {
  if (!v) return true;
  if (/^\/[a-z0-9/_.-]+\.(webp|png|jpe?g|avif|gif|svg)$/i.test(v) && !v.includes("..") && !v.startsWith("//")) return true;
  if (/^\/api\/media\/(banners|library)\/[a-f0-9]{32}\.(jpg|png|webp)$/.test(v)) return true;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !!u.hostname;
  } catch {
    return false;
  }
}

const text = (max: number) => z.string().trim().max(max, `Keep it under ${max} characters`).default("");
const href = z.string().trim().max(300).default("").refine(isSafeHref, "Links must start with / (a page on this site), # (a part of the home page) or https://");
const image = z.string().trim().max(500).default("").refine(isSafeImage, "Pictures must be an upload, a file in /public, or an https:// address");
const anchor = z.string().trim().max(40).default("").refine((v) => !v || /^[a-z0-9][a-z0-9-]*$/.test(v), "The anchor can only use lowercase letters, numbers and dashes");
const id = z.string().trim().max(40);

/* ---------------- Settings per section type ---------------- */

export const bannerSchema = z.object({
  layout: z.enum(["full", "half", "split", "cover"]).default("full"),
  imageUrl: image,
  imageAlt: text(160),
  imageSide: z.enum(["left", "right"]).default("right"),
  eyebrow: text(60),
  headline: text(100),
  subtext: text(400),
  buttonLabel: text(40),
  buttonLink: href,
  bg: swatch.default("cream"),
  /** Only read from the first banner of a slider. */
  autoplay: z.boolean().default(false),
  anchor,
});

export const PRODUCT_SOURCES = {
  bestsellers: "Best sellers",
  newest: "Newest",
  category: "One category",
  picked: "Hand-picked products",
  offer: "Products on offer",
  combos: "Combos & hampers",
} as const;
export type ProductSource = keyof typeof PRODUCT_SOURCES;

export const productsSchema = z.object({
  eyebrow: text(60),
  heading: text(100),
  subtext: text(240),
  source: z.enum(Object.keys(PRODUCT_SOURCES) as [ProductSource, ...ProductSource[]]).default("bestsellers"),
  categoryId: id.default(""),
  productIds: z.array(id).max(12).default([]),
  limit: z.number().int().min(4).max(12).default(8),
  layout: z.enum(["grid", "scroller"]).default("grid"),
  seeAllLabel: text(30),
  seeAllLink: href,
  anchor,
});

export const categoriesSchema = z.object({
  eyebrow: text(60),
  heading: text(100),
  subtext: text(240),
  /** Empty = every category, in the store's order. */
  categoryIds: z.array(id).max(24).default([]),
  showImages: z.boolean().default(true),
  anchor,
});

export const flashSaleSchema = z.object({
  offerId: id.default(""),
  eyebrow: text(60),
  /** Empty = the offer's customer label. */
  heading: text(100),
  subtext: text(240),
  limit: z.number().int().min(4).max(12).default(8),
  layout: z.enum(["grid", "scroller"]).default("scroller"),
  anchor,
});

export const testimonialsSchema = z.object({
  eyebrow: text(60),
  heading: text(100),
  source: z.enum(["reviews", "manual"]).default("reviews"),
  limit: z.number().int().min(2).max(9).default(3),
  quotes: z.array(z.object({ quote: z.string().trim().min(1, "A quote can't be empty").max(400), name: text(60), place: text(60) })).max(9).default([]),
  bg: swatch.default("none"),
  anchor,
});

export const recipesSchema = z.object({
  eyebrow: text(60),
  heading: text(100),
  kind: z.enum(["ALL", "RECIPE", "ARTICLE"]).default("RECIPE"),
  limit: z.number().int().min(2).max(9).default(3),
  anchor,
});

export const newsletterSchema = z.object({
  eyebrow: text(60),
  heading: text(100),
  text: text(300),
  buttonLabel: text(40),
  bg: swatch.default("lilac"),
  anchor,
});

export const textSchema = z.object({
  style: z.enum(["plain", "card", "band", "princess"]).default("plain"),
  /** Use h1 only for the one main heading of the page. */
  headingTag: z.enum(["h1", "h2"]).default("h2"),
  eyebrow: text(60),
  heading: text(120),
  /** Markdown-lite: blank line = new paragraph, "- " = list item, **bold**, *italic*, [text](/link). */
  body: text(2000),
  buttons: z.array(z.object({ label: z.string().trim().min(1).max(40), link: href, kind: z.enum(["primary", "ghost", "accent"]).default("primary") })).max(2).default([]),
  imageUrl: image,
  imageAlt: text(160),
  anchor,
});

/** Instagram reel or post address. */
export const isInstagramUrl = (v: string) => /^https:\/\/(www\.)?instagram\.com\/(reel|reels|p)\/[A-Za-z0-9_-]{5,40}\/?(\?[^\s]*)?$/.test(v);

export const needsSchema = z.object({
  eyebrow: text(60),
  heading: text(100),
  subtext: text(240),
  tiles: z.array(z.object({
    label: z.string().trim().min(1, "Every tile needs a label").max(40),
    emoji: z.string().trim().max(8).default(""),
    imageUrl: image,
    link: href.refine((v) => !!v, "Every tile needs a link, e.g. /c/all?tag=kids"),
    bg: swatch.default("cream"),
  })).min(1, "Add at least one tile").max(8).default([]),
  anchor,
});

export const reelsSchema = z.object({
  eyebrow: text(60),
  heading: text(100),
  subtext: text(240),
  reels: z.array(z.object({
    url: z.string().trim().max(300).refine(isInstagramUrl, "Paste the reel’s Instagram address, e.g. https://www.instagram.com/reel/AbC123/"),
    caption: text(120),
    imageUrl: image,
  })).min(1, "Add at least one reel").max(8).default([]),
  profileUrl: z.string().trim().max(200).default("").refine((v) => !v || /^https:\/\/(www\.)?instagram\.com\/[A-Za-z0-9_.]{1,30}\/?$/.test(v), "Your profile address, e.g. https://www.instagram.com/nutrifoodzee/"),
  anchor,
});

export const SECTION_SCHEMAS = {
  BANNER: bannerSchema,
  PRODUCTS: productsSchema,
  CATEGORIES: categoriesSchema,
  FLASH_SALE: flashSaleSchema,
  TESTIMONIALS: testimonialsSchema,
  RECIPES: recipesSchema,
  NEWSLETTER: newsletterSchema,
  TEXT: textSchema,
  NEEDS: needsSchema,
  REELS: reelsSchema,
} as const;

export type BannerConfig = z.infer<typeof bannerSchema>;
export type ProductsConfig = z.infer<typeof productsSchema>;
export type CategoriesConfig = z.infer<typeof categoriesSchema>;
export type FlashSaleConfig = z.infer<typeof flashSaleSchema>;
export type TestimonialsConfig = z.infer<typeof testimonialsSchema>;
export type RecipesConfig = z.infer<typeof recipesSchema>;
export type NewsletterConfig = z.infer<typeof newsletterSchema>;
export type TextConfig = z.infer<typeof textSchema>;
export type NeedsConfig = z.infer<typeof needsSchema>;
export type ReelsConfig = z.infer<typeof reelsSchema>;
export type ConfigOf = {
  BANNER: BannerConfig; PRODUCTS: ProductsConfig; CATEGORIES: CategoriesConfig; FLASH_SALE: FlashSaleConfig;
  TESTIMONIALS: TestimonialsConfig; RECIPES: RecipesConfig; NEWSLETTER: NewsletterConfig; TEXT: TextConfig;
  NEEDS: NeedsConfig; REELS: ReelsConfig;
};

/** A section with its parsed settings (a discriminated union on `type`). */
export type HomeSectionOf<T extends SectionType = SectionType> = T extends SectionType
  ? { id: string; type: T; title: string | null; config: ConfigOf[T]; isActive: boolean; startsAt: Date | null; endsAt: Date | null; sortOrder: number }
  : never;

export const isSectionType = (v: string): v is SectionType => (SECTION_TYPES as readonly string[]).includes(v);

/** Validates settings for a type. Returns the parsed config or the first problem in plain words. */
export function parseConfig<T extends SectionType>(type: T, raw: unknown): { ok: true; config: ConfigOf[T] } | { ok: false; error: string } {
  const r = SECTION_SCHEMAS[type].safeParse(raw ?? {});
  if (r.success) return { ok: true, config: r.data as ConfigOf[T] };
  const i = r.error.issues[0];
  const where = i?.path?.length ? `${i.path.join(" › ")}: ` : "";
  return { ok: false, error: `${where}${i?.message ?? "Please check the settings"}` };
}

/** Sensible starting settings for a new section. */
export function defaultConfig<T extends SectionType>(type: T): ConfigOf[T] {
  const starters: { [K in SectionType]: Record<string, unknown> } = {
    BANNER: { headline: "Wholesome millet foods for the family", subtext: "Real millets, no maida, no palm oil.", buttonLabel: "Shop now", buttonLink: "/c/all", bg: "cream" },
    PRODUCTS: { eyebrow: "Most loved", heading: "Best sellers", seeAllLabel: "See all", seeAllLink: "/c/all" },
    CATEGORIES: { eyebrow: "Our range", heading: "Shop by category" },
    FLASH_SALE: { eyebrow: "Flash sale", subtext: "Hurry, the clock is ticking!" },
    TESTIMONIALS: { eyebrow: "Happy families", heading: "What parents say" },
    RECIPES: { eyebrow: "From our kitchen", heading: "Millet recipes" },
    NEWSLETTER: { eyebrow: "Join the Club", heading: "Be first to hear about offers", text: "Sign in with your phone number to get members-only offers, early access to new treats and loyalty points on every order.", buttonLabel: "Join the Club" },
    TEXT: { heading: "A note from us", body: "Write a few lines here." },
    // Labels describe what is in the pack (tags staff set), not health claims.
    NEEDS: {
      eyebrow: "Find your fit", heading: "Shop by need",
      tiles: [
        { label: "For kids", emoji: "🧒", link: "/c/all?tag=kids", bg: "candy" },
        { label: "No added sugar", emoji: "🍯", link: "/c/all?tag=no-added-sugar", bg: "mint" },
        { label: "High fibre", emoji: "🌾", link: "/c/all?tag=high-fibre", bg: "cream" },
        { label: "Gluten free", emoji: "🌱", link: "/c/all?tag=gluten-free", bg: "sky" },
      ],
    },
    REELS: { eyebrow: "On Instagram", heading: "Watch us cook with millets", reels: [{ url: "https://www.instagram.com/reel/REPLACEME/", caption: "Replace with your reel" }] },
  };
  return SECTION_SCHEMAS[type].parse(starters[type]) as ConfigOf[T];
}

/* ---------------- Schedule helpers (India time) ---------------- */

const TZ = "Asia/Kolkata";

/** "YYYY-MM-DDTHH:mm" in India time, for datetime-local inputs. */
export function toIstInput(d: Date | null | undefined) {
  if (!d) return "";
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "00";
  return `${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}`;
}

/** Parses a datetime-local value as India time. Null for blank; NaN date for junk. */
export function fromIstInput(v: string) {
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return new Date(NaN);
  return new Date(`${v}:00+05:30`);
}

/** "3 Dec 2026, 11:59 pm" in India time. */
export const istDateTime = (d: Date | string) =>
  new Date(d).toLocaleString("en-IN", { timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });

export type SectionState = "live" | "off" | "scheduled" | "ended";
export function sectionState(s: { isActive: boolean; startsAt: Date | null; endsAt: Date | null }, now = new Date()): SectionState {
  if (!s.isActive) return "off";
  if (s.startsAt && s.startsAt > now) return "scheduled";
  if (s.endsAt && s.endsAt <= now) return "ended";
  return "live";
}

/** Fills {subscriptionPct} and {freeShippingAbove} in banner/text copy. */
export function fillTokens(s: string, vars: { subscriptionPct?: number; freeShippingAbove?: string }) {
  return s
    .replace(/\{subscriptionPct\}/g, vars.subscriptionPct != null ? String(vars.subscriptionPct) : "")
    .replace(/\{freeShippingAbove\}/g, vars.freeShippingAbove ?? "");
}
