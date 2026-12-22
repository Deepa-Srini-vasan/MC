import Link from "next/link";
import { categoryIcon } from "@/lib/catalog/categoryIcons";
import type { ReactNode } from "react";
import { ProductCardView } from "@/components/ProductCardView";
import { ProductImage } from "@/components/ProductImage";
import { Countdown } from "@/components/promo/Countdown";
import { getSettings } from "@/lib/core/settings";
import { rupees } from "@/lib/core/money";
import type { PublicCard } from "@/lib/content/cards";
import {
  categoriesFor, flashSaleFor, productsFor, quotesFor, recipesFor, fillTokens, istDateTime, SWATCHES,
  type CategoryTile, type FlashSaleData, type HomeSectionOf, type Quote, type RecipeCard, type SectionState, type BannerConfig,
} from "@/lib/content/homeSections";
import { BannerSlide, CoverBanner, NewsletterView, PanelBanner, SectionHeading, StoryBanner, TextView , NeedsView, ReelsView } from "./SectionViews";
import { BannerCarousel } from "./BannerCarousel";
import { getT } from "@/i18n/server";
import type { TFn } from "@/i18n/core";
import type { TKey } from "@/i18n/types";

/** Soft natural backgrounds behind category packs (leaf, millet, sky, clay, sage, oat). */
const TILE_TINTS = ["bg-leaf-50", "bg-grain-50", "bg-sky-100", "bg-[#f6e6dc]", "bg-[#e9f0e1]", "bg-[#f4ecd8]"];

type T = TFn<TKey>;

/**
 * Renders the home page builder's sections (everything below the hero).
 * Neighbouring full/half banners become one slider; neighbouring storybook "chapter" banners
 * share one block. Sections with nothing to show (no products, ended flash sale…) are skipped.
 */

type Section = HomeSectionOf & { state?: SectionState };
type Loaded =
  | { s: Section; kind: "products"; cards: PublicCard[] }
  | { s: Section; kind: "categories"; cats: CategoryTile[] }
  | { s: Section; kind: "flash"; sale: FlashSaleData | null }
  | { s: Section; kind: "quotes"; quotes: Quote[] }
  | { s: Section; kind: "recipes"; recipes: RecipeCard[] }
  | { s: Section; kind: "static" };

async function load(s: Section): Promise<Loaded> {
  try {
    switch (s.type) {
      case "PRODUCTS": return { s, kind: "products", cards: await productsFor(s.config) };
      case "CATEGORIES": return { s, kind: "categories", cats: await categoriesFor(s.config) };
      case "FLASH_SALE": return { s, kind: "flash", sale: await flashSaleFor(s.config) };
      case "TESTIMONIALS": return { s, kind: "quotes", quotes: await quotesFor(s.config) };
      case "RECIPES": return { s, kind: "recipes", recipes: await recipesFor(s.config) };
      default: return { s, kind: "static" };
    }
  } catch (e) {
    // One broken section must not take the home page down.
    console.error(`home section ${s.id} failed to load`, e);
    return { s, kind: "static" };
  }
}

function isEmpty(l: Loaded) {
  if (l.kind === "products") return !l.cards.length;
  if (l.kind === "categories") return !l.cats.length;
  if (l.kind === "flash") return !l.sale;
  if (l.kind === "quotes") return !l.quotes.length;
  if (l.kind === "recipes") return !l.recipes.length;
  return false;
}

/** Staff preview: outline sections customers can't see, with the reason. */
function PreviewFrame({ s, empty, children }: { s: Section; empty?: boolean; children: ReactNode }) {
  if (!s.state || (s.state === "live" && !empty)) return <>{children}</>;
  const why = empty
    ? "Hidden: nothing to show right now"
    : s.state === "off" ? "Hidden: switched off"
    : s.state === "scheduled" ? `Scheduled: shows from ${istDateTime(s.startsAt!)}`
    : `Ended ${istDateTime(s.endsAt!)}`;
  return (
    <div className="relative rounded-md outline-dashed outline-2 outline-offset-[-3px] outline-[#c2502b]/80">
      <span className="absolute left-4 top-3 z-20 rounded-[3px] bg-[#c2502b] px-3 py-0.5 text-xs font-bold text-white">Preview · {why}</span>
      {children}
    </div>
  );
}

function Cards({ cards, layout }: { cards: PublicCard[]; layout: "grid" | "scroller" }) {
  if (layout === "scroller") {
    return (
      <ul className="no-scrollbar -mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:gap-5 sm:px-0">
        {cards.map((c) => (
          <li key={c.id} className="w-[46%] shrink-0 snap-start sm:w-[30%] md:w-[23%] lg:w-[22%] [&>article]:h-full">
            <ProductCardView c={c} />
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-4 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
      {cards.map((c) => <ProductCardView key={c.id} c={c} />)}
    </div>
  );
}

function Stars({ n, t }: { n: number; t: T }) {
  return (
    <span className="text-grain-600" role="img" aria-label={t("home.sections.stars", { n })}>
      {"★".repeat(n)}<span className="text-line">{"★".repeat(5 - n)}</span>
    </span>
  );
}

/** "on {product}" with the product name as a link, in the word order of the language. */
function ReviewOn({ t, product }: { t: T; product: { slug: string; name: string } }) {
  const [before, after = ""] = t("home.sections.reviewOn").split("{product}");
  return <>{before}<Link href={`/p/${product.slug}`} className="text-leaf-700 underline">{product.name}</Link>{after}</>;
}

/**
 * Icon beside a section's small label, chosen by what the section shows (not its wording, which
 * staff can edit and which is translated). Client artwork (originals in design/originals), resized into /brand/icons.
 */
function eyebrowIconFor(s: Loaded["s"]): string | null {
  switch (s.type) {
    case "CATEGORIES": return "/brand/icons/our-range.webp"; // Our range
    case "PRODUCTS":
      if (s.config.source === "bestsellers") return "/brand/icons/badge-heart.webp"; // Most loved
      if (s.config.source === "combos") return "/brand/icons/combos.webp"; // Better value
      return null;
    case "TEXT": return s.config.style === "band" ? "/brand/icons/badge-flask.webp" : null; // Our promise
    case "BANNER": return /\{subscriptionPct\}/.test(s.config.subtext ?? "") ? "/brand/icons/account/subscriptions.webp" : null; // Subscribe & save
    default: return null;
  }
}

function renderOne(l: Loaded, vars: { subscriptionPct: number; freeShippingAbove: string }, t: T): ReactNode {
  const s = l.s;
  const hid = `hs-${s.id}`;
  switch (s.type) {
    case "TEXT": {
      const c = { ...s.config, heading: fillTokens(s.config.heading, vars), body: fillTokens(s.config.body, vars) };
      return <section id={c.anchor || undefined} aria-label={c.heading || undefined} className="relative scroll-mt-28"><TextView c={c} eyebrowIcon={eyebrowIconFor(s)} /></section>;
    }
    case "NEEDS":
      return <section id={s.config.anchor || undefined} aria-labelledby={s.config.heading ? hid : undefined} className="scroll-mt-28"><NeedsView c={s.config} id={hid} /></section>;
    case "REELS":
      return <section id={s.config.anchor || undefined} aria-labelledby={s.config.heading ? hid : undefined} className="scroll-mt-28"><ReelsView c={s.config} id={hid} watchLabel={t("home.sections.watchReel")} followLabel={t("home.sections.followInstagram")} /></section>;
    case "NEWSLETTER":
      return <section id={s.config.anchor || undefined} aria-label={s.config.heading || t("home.sections.joinClub")} className="scroll-mt-28"><NewsletterView c={s.config} joinLabel={t("home.sections.joinClub")} note={t("home.sections.newsletterNote")} /></section>;
    case "BANNER": {
      const c = { ...s.config, subtext: fillTokens(s.config.subtext, vars), headline: fillTokens(s.config.headline, vars) };
      return <section aria-label={c.headline || t("home.sections.banner")} className="wrap">{c.layout === "cover" ? <CoverBanner c={c} eyebrowIcon={eyebrowIconFor(s)} /> : c.layout === "split" ? <PanelBanner c={c} eyebrowIcon={eyebrowIconFor(s)} /> : <BannerSlide c={c} half={c.layout === "half"} />}</section>;
    }
    case "PRODUCTS": {
      if (l.kind !== "products") return null;
      const c = s.config;
      return (
        <section id={c.anchor || undefined} aria-labelledby={c.heading ? hid : undefined} className="wrap scroll-mt-28">
          <SectionHeading id={hid} eyebrow={c.eyebrow} eyebrowIcon={eyebrowIconFor(s)} heading={c.heading} subtext={c.subtext} seeAll={c.seeAllLabel && c.seeAllLink ? { label: c.seeAllLabel, link: c.seeAllLink } : null} />
          <Cards cards={l.cards} layout={c.layout} />
        </section>
      );
    }
    case "CATEGORIES": {
      if (l.kind !== "categories") return null;
      const c = s.config;
      return (
        <section id={c.anchor || undefined} aria-labelledby={c.heading ? hid : undefined} className="wrap scroll-mt-28">
          <SectionHeading id={hid} eyebrow={c.eyebrow} eyebrowIcon={eyebrowIconFor(s)} heading={c.heading} subtext={c.subtext} align="center" />
          {c.showImages ? (
            <div className={`grid grid-cols-2 gap-4 sm:grid-cols-3 ${c.categoryIds.length ? "lg:grid-cols-6" : "lg:grid-cols-4"}`}>
              {[
                ...l.cats,
                // With "all categories" the grid also gets Combos and Offers tiles (2 rows of 4 on desktop).
                ...(c.categoryIds.length ? [] : [
                  { id: "combos", slug: "all?combo=1", name: t("header.combosShort"), icon: categoryIcon("combos"), image: null },
                  { id: "offers", slug: "all?offer=1", name: t("header.offers"), icon: categoryIcon("offers"), image: null },
                ]),
              ].map((cat, i) => {
                const icon = "icon" in cat ? cat.icon : categoryIcon(cat.slug);
                return (
                  <Link key={cat.id} href={`/c/${cat.slug}`} className="group grid overflow-hidden rounded-[22px] bg-white p-2 shadow-[0_10px_22px_-12px_rgba(40,32,20,.3)] transition duration-200 ease-out hover:-translate-y-0.5 hover:shadow-[0_16px_30px_-14px_rgba(40,32,20,.4)]">
                    {icon ? (
                      <span className="relative block aspect-[4/3] w-full overflow-hidden rounded-[16px] bg-[#fdf6e9]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={icon} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-contain p-4 drop-shadow-[0_8px_10px_rgba(80,50,10,.18)] transition duration-300 ease-out group-hover:scale-[1.06]" />
                      </span>
                    ) : (
                      <span className={`grid aspect-[4/3] w-full place-items-center rounded-[16px] p-4 ${TILE_TINTS[i % TILE_TINTS.length]}`}>
                        <ProductImage name={cat.name} color={cat.image?.color ?? "#1e3a68"} imageUrl={cat.image?.url} label={t("home.sections.shopNow")} bare />
                      </span>
                    )}
                    <span className="px-1 pb-1.5 pt-2.5 text-center font-sans text-[14.5px] font-extrabold leading-tight text-ink group-hover:text-leaf-700">{cat.name}</span>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-wrap justify-center gap-3">
              {l.cats.map((cat) => (
                <Link key={cat.id} href={`/c/${cat.slug}`} className="rounded-[3px] border border-line bg-white px-5 py-2.5 font-semibold transition-colors hover:border-leaf-700 hover:text-leaf-700">{cat.name}</Link>
              ))}
            </div>
          )}
        </section>
      );
    }
    case "FLASH_SALE": {
      if (l.kind !== "flash" || !l.sale) return null;
      const c = s.config;
      const sale = l.sale;
      return (
        <section id={c.anchor || undefined} aria-labelledby={hid} className="wrap scroll-mt-28">
          <div className="relative overflow-hidden rounded-md border border-grain-300 bg-grain-50 p-5 sm:p-8">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-5">
              <div className="grid gap-1">
                <span className="eyebrow !text-[#b3261e]">{c.eyebrow || t("home.sections.flashSale")}</span>
                <h2 id={hid} className="text-3xl sm:text-4xl">{c.heading || sale.label}</h2>
                {c.subtext && <p className="text-ink-soft">{c.subtext}</p>}
              </div>
              <div className="grid gap-2">
                <Countdown endsAt={sale.endsAt} variant="big" />
              </div>
            </div>
            {sale.cards.length > 0 && <Cards cards={sale.cards} layout={c.layout} />}
            <Link href={sale.link} className="btn-primary mt-6 px-7 py-3 text-base">{t("home.sections.shopSale")}</Link>
          </div>
        </section>
      );
    }
    case "TESTIMONIALS": {
      if (l.kind !== "quotes") return null;
      const c = s.config;
      const sw = SWATCHES[c.bg];
      return (
        <section id={c.anchor || undefined} aria-labelledby={c.heading ? hid : undefined} className="wrap scroll-mt-28">
          <div className={c.bg === "none" ? "" : `rounded-md p-6 sm:p-10 ${sw.cls}`}>
            <SectionHeading id={hid} eyebrow={c.eyebrow} heading={c.heading} align="center" />
            <ul className="grid gap-5 md:grid-cols-3">
              {l.quotes.map((q, i) => (
                <li key={i}>
                  <figure className="grid h-full content-between gap-4 rounded-md border border-line bg-white p-6 text-ink">
                    <blockquote className="grid gap-2">
                      {q.rating && <Stars n={q.rating} t={t} />}
                      <p className="font-display text-lg italic leading-relaxed">“{q.quote}”</p>
                    </blockquote>
                    <figcaption className="text-sm font-semibold text-ink-soft">
                      {q.name}{q.place ? `, ${q.place}` : ""}
                      {q.product && <> · <ReviewOn t={t} product={q.product} /></>}
                    </figcaption>
                  </figure>
                </li>
              ))}
            </ul>
          </div>
        </section>
      );
    }
    case "RECIPES": {
      if (l.kind !== "recipes") return null;
      const c = s.config;
      return (
        <section id={c.anchor || undefined} aria-labelledby={c.heading ? hid : undefined} className="wrap scroll-mt-28">
          <SectionHeading id={hid} eyebrow={c.eyebrow} heading={c.heading} seeAll={{ label: t("home.sections.allRecipes"), link: "/recipes" }} />
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {l.recipes.map((r) => (
              <li key={r.slug}>
                <Link href={`/recipes/${r.slug}`} className="group grid h-full overflow-hidden rounded-md border border-line bg-white transition-colors hover:border-leaf-700">
                  <div className="relative aspect-[4/3] bg-grain-50">
                    {r.coverImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={r.coverImage} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
                    ) : (
                      <span className="absolute inset-0 grid place-items-center font-display text-3xl text-grain-300" aria-hidden>❦</span>
                    )}
                  </div>
                  <div className="grid gap-1 p-5">
                    <span className="eyebrow">{r.kind === "RECIPE" ? t("home.sections.recipe") : t("home.sections.article")}{r.minutes ? ` · ${t("common.mins", { count: r.minutes })}` : ""}</span>
                    <h3 className="text-xl leading-snug group-hover:text-leaf-700">{r.title}</h3>
                    {r.excerpt && <p className="line-clamp-2 text-sm text-ink-soft">{r.excerpt}</p>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      );
    }
  }
}

type Block =
  | { kind: "one"; item: Loaded; empty: boolean }
  | { kind: "slider"; items: Loaded[] }
  | { kind: "story"; items: Loaded[] };

const bannerOf = (l: Loaded): BannerConfig | null => (l.s.type === "BANNER" ? l.s.config : null);

export async function HomeSections({ sections, preview = false }: { sections: Section[]; preview?: boolean }) {
  const [loaded, settings, t] = await Promise.all([Promise.all(sections.map(load)), getSettings(), getT()]);
  const vars = { subscriptionPct: settings.subscriptionDiscountPct, freeShippingAbove: rupees(settings.freeShippingAbovePaise) };

  // Group neighbours: sliders of full/half banners, and storybook chapters.
  const blocks: Block[] = [];
  for (const l of loaded) {
    const empty = isEmpty(l);
    if (empty && !preview) continue;
    const b = bannerOf(l);
    const last = blocks[blocks.length - 1];
    if (b && b.layout !== "split" && b.layout !== "cover") {
      if (last?.kind === "slider") last.items.push(l);
      else blocks.push({ kind: "slider", items: [l] });
    } else if (b && b.layout === "split" && b.bg === "none") {
      if (last?.kind === "story") last.items.push(l);
      else blocks.push({ kind: "story", items: [l] });
    } else blocks.push({ kind: "one", item: l, empty });
  }

  const isBand = (b?: Block) => b?.kind === "one" && b.item.s.type === "TEXT" && b.item.s.config.style === "band";
  return (
    <>
      {blocks.map((b, i) => {
        const prev = blocks[i - 1];
        // Spacing matches the original hand-built page: chapters carry their own roomy padding,
        // full-width bands sit flush against them, everything else gets a gap above.
        const flush = prev?.kind === "story" || isBand(prev);
        if (b.kind === "story") {
          return (
            <section key={b.items[0].s.id} aria-label={t("home.sections.ourStory")} className="wrap grid gap-16 py-16 sm:gap-24 sm:py-24">
              {b.items.map((l) => (
                <PreviewFrame key={l.s.id} s={l.s}>
                  <StoryBanner c={{ ...bannerOf(l)!, subtext: fillTokens(bannerOf(l)!.subtext, vars) }} />
                </PreviewFrame>
              ))}
            </section>
          );
        }
        const pad = isBand(b) ? (flush ? "" : "mt-16 sm:mt-24") : flush && isBand(prev) ? "pt-16 sm:pt-24" : flush ? "" : "pt-16 sm:pt-24";
        if (b.kind === "slider") {
          const first = bannerOf(b.items[0])!;
          if (b.items.length === 1) {
            return <div key={first.anchor || b.items[0].s.id} id={first.anchor || undefined} className={`scroll-mt-28 ${pad}`}><PreviewFrame s={b.items[0].s}>{renderOne(b.items[0], vars, t)}</PreviewFrame></div>;
          }
          return (
            <section key={b.items[0].s.id} id={first.anchor || undefined} aria-label={t("home.sections.featured")} className={`wrap scroll-mt-28 ${pad}`}>
              <BannerCarousel autoplay={first.autoplay} widths={b.items.map((l) => (bannerOf(l)!.layout === "half" ? "half" : "full"))}>
                {b.items.map((l) => {
                  const c = bannerOf(l)!;
                  return (
                    <PreviewFrame key={l.s.id} s={l.s}>
                      <BannerSlide c={{ ...c, headline: fillTokens(c.headline, vars), subtext: fillTokens(c.subtext, vars) }} half={c.layout === "half"} />
                    </PreviewFrame>
                  );
                })}
              </BannerCarousel>
            </section>
          );
        }
        return (
          <div key={b.item.s.id} className={pad}>
            <PreviewFrame s={b.item.s} empty={b.empty}>
              {b.empty ? <p className="wrap py-6 text-center text-sm font-semibold text-ink-soft">{b.item.s.title || b.item.s.type}: nothing to show right now.</p> : renderOne(b.item, vars, t)}
            </PreviewFrame>
          </div>
        );
      })}
    </>
  );
}
