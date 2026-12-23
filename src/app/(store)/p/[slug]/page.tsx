import Link from "next/link";
import { milletLabel } from "@/components/catalogLabels";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/core/db";
import { productInclude, listProducts, stockOf, ratingOf, TAG_LABELS, visibleProductWhere, scheduleState } from "@/lib/catalog/catalog";
import { ProductImage } from "@/components/ProductImage";
import { ProductCard } from "@/components/ProductCard";
import { BuyBox } from "./BuyBox";
import { ReviewForm } from "./ReviewForm";
import { readSession, requireStaff } from "@/lib/auth/auth";
import { siteUrl, BRAND } from "@/lib/core/site";
import { JsonLd, breadcrumbLd, absUrl } from "@/components/JsonLd";
import { TrackEvent } from "@/components/analytics/TrackEvent";
import { getSettings } from "@/lib/core/settings";
import { emiConfigFrom } from "@/lib/payments/emi";
import { WishlistHeart } from "@/components/wishlist/WishlistHeart";
import { RecentlyViewed, RecordView } from "@/components/recent/RecentlyViewed";
import { activeOffers, badgeFor } from "@/lib/marketing/offers";
import { Countdown } from "@/components/promo/Countdown";
import { notifyInfoFor } from "@/lib/catalog/backInStock";
import { currentTier, tierEarnPct } from "@/lib/marketing/loyaltyTiers";
import { ProductExtras } from "@/components/product/ProductExtras";
import { detailsFor } from "@/lib/catalog/attributes";
import { socialProof, proofFor } from "@/lib/catalog/socialProof";
import { CompareToggle } from "@/components/compare/CompareToggle";
import { localizeProduct, localizeCategories } from "@/lib/core/translate";
import { getT, getLocale } from "@/i18n/server";
import { localeAlternates, ogLocale } from "@/i18n/seo";
import { formatDate } from "@/i18n/format";
import { getStoreContent, getStoreLegal, LEGAL_ENTITY } from "@/lib/content/storeContent";
import { HTML_LANG } from "@/i18n/config";
import { recommendFor } from "@/lib/catalog/recommendations";
import { FrequentlyBoughtTogether, type FbtItem } from "@/components/product/FrequentlyBoughtTogether";
import { ProductVideos } from "@/components/product/ProductVideos";
import { thumbUrl, embedUrl, type VideoProvider } from "@/lib/catalog/productVideoRules";
import { TAG_ICONS } from "@/lib/catalog/categoryIcons";
import { shownNutrition } from "@/lib/catalog/nutrition";

/** "of which sugars" → "ofWhichSugars" (key under product.nutrients). */
const nutrientKey = (label: string) =>
  label.trim().toLowerCase().replace(/[^a-z0-9]+(.)/g, (_, c: string) => c.toUpperCase()).replace(/[^a-zA-Z0-9]/g, "");

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const HERO_IMAGE = "/world/bg-1200.webp"; // share preview when there is no product photo

/**
 * Visible products for everyone. With ?preview=1, staff who can manage products also see
 * hidden / scheduled / ended ones (marked with a banner, never indexed).
 */
async function loadRaw(slug: string, preview: boolean) {
  const live = await db.product.findFirst({ where: { slug, ...visibleProductWhere() }, include: productInclude });
  if (live || !preview) return { p: live, preview: false };
  if (!(await requireStaff("products"))) return { p: null, preview: false };
  return { p: await db.product.findFirst({ where: { slug }, include: productInclude }), preview: true };
}

/** The product with its text (and its category's) in the visitor's language where translated. */
async function load(slug: string, preview: boolean) {
  const r = await loadRaw(slug, preview);
  if (!r.p) return r;
  const [p, [category]] = await Promise.all([localizeProduct(r.p), localizeCategories([r.p.category])]);
  return { p: { ...p, category }, preview: r.preview };
}

const wantsPreview = (sp: Record<string, string | string[] | undefined>) => sp.preview === "1";

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { p, preview } = await load((await params).slug, wantsPreview(await searchParams));
  if (!p) return {};
  const locale = await getLocale();
  const title = p.seoTitle ?? p.name;
  const description = p.seoDesc ?? p.shortDesc;
  const image = p.imageUrl ?? HERO_IMAGE;
  return {
    title,
    description,
    alternates: await localeAlternates(`/p/${p.slug}`, locale),
    openGraph: { type: "website", title, description, url: `/p/${p.slug}`, siteName: BRAND, locale: ogLocale(locale), images: [{ url: image, alt: p.name }] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
    ...(preview ? { robots: { index: false, follow: false } } : {}),
  };
}

export default async function ProductPage({ params, searchParams }: Props) {
  const sp = await searchParams;
  const { p, preview } = await load((await params).slug, wantsPreview(sp));
  // ?v=<pack id> opens that pack (shopping feed links: the landing page must show the item's price).
  const wantVariant = typeof sp.v === "string" ? sp.v.slice(0, 40) : undefined;
  if (!p) notFound();
  const [related, session, settings, t, locale, legal, store] = await Promise.all([listProducts({ category: p.category.slug }), readSession(), getSettings(), getT(), getLocale(), getStoreLegal(), getStoreContent()]);
  const offerBadge = badgeFor(await activeOffers(), { productId: p.id, categoryId: p.categoryId, variantIds: p.variants.map((v) => v.id) });
  // Only real label values; placeholders ("— g") are never shown (src/lib/catalog/nutrition.ts).
  const nutrition = shownNutrition(p.nutrition);
  const tags = p.tags.split(",").filter(Boolean);
  const rating = ratingOf(p);
  const variants = p.variants.map((v) => ({
    id: v.id, label: v.label, mrpPaise: v.mrpPaise, pricePaise: v.pricePaise, netGrams: v.netGrams, stock: stockOf(v),
  }));
  const [notifyInfo, tier, detailMap] = await Promise.all([notifyInfoFor(session?.uid, variants.filter((v) => v.stock <= 0).map((v) => v.id)), currentTier(session?.uid), detailsFor([p.id], locale, { yes: t("product.page.yes"), no: t("product.page.no") })]);
  const details = detailMap.get(p.id) ?? [];

  const videos = (await db.productVideo.findMany({ where: { productId: p.id, approved: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }))
    .map((v) => ({ id: v.id, title: v.title, provider: v.provider as VideoProvider, ref: v.ref, createdAt: v.createdAt }));
  const base = siteUrl();
  const url = `${base}/p/${p.slug}`;
  // Search engines: YouTube videos have a still image, which VideoObject needs.
  const videoLd = videos.filter((v) => v.provider === "YOUTUBE").map((v) => ({
    "@type": "VideoObject", name: v.title, description: p.seoDesc ?? p.shortDesc, thumbnailUrl: thumbUrl(v), uploadDate: v.createdAt.toISOString(), embedUrl: embedUrl(v).split("?")[0],
  }));
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: p.name,
    description: p.seoDesc ?? p.shortDesc,
    image: [absUrl(base, p.imageUrl ?? HERO_IMAGE)],
    url,
    inLanguage: HTML_LANG[locale],
    sku: p.variants[0]?.sku,
    category: p.category.name,
    brand: { "@type": "Brand", name: BRAND },
    offers: p.variants.map((v) => ({
      "@type": "Offer",
      sku: v.sku,
      name: `${p.name} – ${v.label}`,
      url,
      priceCurrency: "INR",
      price: (v.pricePaise / 100).toFixed(2),
      itemCondition: "https://schema.org/NewCondition",
      availability: stockOf(v) > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      seller: { "@type": "Organization", name: BRAND },
    })),
    ...(details.length ? { additionalProperty: details.map((d) => ({ "@type": "PropertyValue", name: d.name, value: d.value })) } : {}),
    ...(videoLd.length ? { subjectOf: videoLd } : {}),
    ...(rating ? { aggregateRating: { "@type": "AggregateRating", ratingValue: rating.avg.toFixed(1), reviewCount: rating.count, bestRating: 5, worstRating: 1 } } : {}),
  };
  // Sub-category products show their main category in the trail too.
  const parentCat = p.category.parentId
    ? await db.category.findUnique({ where: { id: p.category.parentId } }).then((c) => (c ? localizeCategories([c]).then((r) => r[0]) : null))
    : null;
  const crumbs = breadcrumbLd(base, [[t("common.home"), "/"], ...(parentCat ? [[parentCat.name, `/c/${parentCat.slug}`] as [string, string]] : []), [p.category.name, `/c/${p.category.slug}`], [p.name, `/p/${p.slug}`]]);
  const first = p.variants.find((v) => stockOf(v) > 0) ?? p.variants[0];
  const schedule = preview ? scheduleState(p) : null;
  // Honest social proof: real paid orders in 30 days (≥ 10); "only N left" is shown by the buy box.
  const proof = preview ? null : proofFor(await socialProof(), p.id, 0);
  // Frequently bought together: this product's first in-stock pack + up to 2 suggestions (server prices).
  const fbtBase = !preview && settings.recommendationsOn > 0 && first && stockOf(first) > 0 ? first : null;
  const fbtOthers = fbtBase ? await recommendFor([p.id], { limit: 2 }).catch((e) => { console.error("[recommendations]", e); return []; }) : [];
  const fbt: FbtItem[] = fbtBase && fbtOthers.length
    ? [
        { productId: p.id, slug: p.slug, name: p.name, imageColor: p.imageColor, imageUrl: p.imageUrl, variantId: fbtBase.id, variantLabel: fbtBase.label, pricePaise: fbtBase.pricePaise, mrpPaise: fbtBase.mrpPaise },
        ...fbtOthers.map((c) => ({ productId: c.id, slug: c.slug, name: c.name, imageColor: c.imageColor, imageUrl: c.imageUrl, variantId: c.variant.id, variantLabel: c.variant.label, pricePaise: c.variant.pricePaise, mrpPaise: c.variant.mrpPaise })),
      ]
    : [];

  return (
    <div className="wrap py-8">
      <RecordView productId={p.id} />
      {preview && (
        <p role="status" className="mb-5 rounded-2xl border-2 border-dashed border-grain-400 bg-grain-50 px-4 py-3 text-sm font-semibold">
          {t("product.page.previewBanner", { reason: t(schedule === "scheduled" ? "product.page.previewScheduled" : schedule === "ended" ? "product.page.previewEnded" : "product.page.previewHidden") })}
        </p>
      )}
      {!preview && <JsonLd data={jsonLd} />}
      {!preview && <JsonLd data={crumbs} />}
      {!preview && first && (
        <TrackEvent event="view_item" value={first.pricePaise / 100} items={[{ item_id: first.id, item_name: p.name, item_variant: first.label, price: first.pricePaise / 100, quantity: 1 }]} />
      )}
      <nav aria-label={t("product.page.breadcrumb")} className="mb-6 text-sm text-ink-soft">
        <Link href="/" className="hover:text-leaf-700">{t("common.home")}</Link> / {parentCat && <><Link href={`/c/${parentCat.slug}`} className="hover:text-leaf-700">{parentCat.name}</Link> / </>}<Link href={`/c/${p.category.slug}`} className="hover:text-leaf-700">{p.category.name}</Link> / <span className="text-ink">{p.name}</span>
      </nav>

      <div className="grid gap-10 md:grid-cols-2">
        <div className="grid content-start gap-3">
          <ProductImage name={p.name} color={p.imageColor} imageUrl={p.imageUrl} label={p.milletType ?? undefined} />
          {!p.imageUrl && <p className="text-center text-xs text-ink-faint">{t("product.page.photoNote")}</p>}
          <ProductVideos videos={videos.map((v) => ({ id: v.id, title: v.title, provider: v.provider, ref: v.ref }))} color={p.imageColor} />
        </div>

        <div className="grid content-start gap-5">
          <div className="grid gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {p.isVeg && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-leaf-700">
                  <span className="grid h-4 w-4 place-items-center border-2 border-leaf-600"><span className="h-2 w-2 rounded-full bg-leaf-600" /></span>
                  {t("product.page.vegetarian")}
                </span>
              )}
              {p.milletType && <span className="pill bg-grain-100 text-grain-700">{milletLabel(t, p.milletType)}</span>}
            </div>
            <div className="flex items-start justify-between gap-3">
              <h1 className="text-3xl font-bold sm:text-4xl">{p.name}</h1>
              <WishlistHeart productId={p.id} name={p.name} className="mt-1 shrink-0" />
            </div>
            {rating && <a href="#reviews" className="text-sm text-ink-soft"><span className="text-grain-600">★</span> {rating.avg.toFixed(1)} · {t("product.page.reviewsCount", { count: rating.count })}</a>}
            {(proof?.bought30 || !preview) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {proof?.bought30 && <span className="text-sm font-bold text-[#a3305c]">{t("product.page.bought", { count: proof.bought30 })}</span>}
                {!preview && <CompareToggle slug={p.slug} name={p.name} className="-ml-2.5" />}
              </div>
            )}
            <p className="text-ink-soft">{p.shortDesc}</p>
            {offerBadge && (
              <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-leaf-800">
                <span className="rounded-full bg-leaf-700 px-2.5 py-1 text-xs font-extrabold text-white">{offerBadge.text}</span>
                {offerBadge.label} <span className="font-normal text-ink-soft">· {t("product.page.offerApplied")}</span>
              </p>
            )}
            {offerBadge?.endsAt && <Countdown endsAt={offerBadge.endsAt} variant="inline" />}
          </div>

          <BuyBox productName={p.name} variants={variants} subscribePct={settings.subscriptionDiscountPct} earnPct={(settings.loyaltyEarnPct * tierEarnPct(tier, settings)) / 100} notify={notifyInfo} emi={emiConfigFrom(settings)} initialVariantId={wantVariant} />

          {tags.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {tags.map((tag) => <li key={tag} className="pill gap-1.5 border border-leaf-200 bg-leaf-50 py-1 text-leaf-700">{TAG_ICONS[tag] && /* eslint-disable-line @next/next/no-img-element -- 24px icon, already small */ <img src={TAG_ICONS[tag]} alt="" className="h-6 w-6 object-contain" />}{t.dyn(`catalog.tags.${tag}`, undefined, TAG_LABELS[tag] ?? tag)}</li>)}
            </ul>
          )}
        </div>
      </div>

      <div className="mt-14 grid gap-10 lg:grid-cols-[1.3fr_1fr]">
        <div className="grid content-start gap-8">
          <section className="grid gap-2">
            <h2 className="text-xl font-bold">{t("product.page.about")}</h2>
            <p className="max-w-prose whitespace-pre-line text-ink-soft">{p.description}</p>
          </section>
          {details.length > 0 && (
            <section className="grid gap-2" aria-labelledby="details-h">
              <h2 id="details-h" className="text-xl font-bold">{t("product.page.details")}</h2>
              <table className="max-w-prose text-sm">
                <tbody>
                  {details.map((d) => (
                    <tr key={d.key} className="border-b border-line last:border-0">
                      <th scope="row" className="py-2 pr-6 text-left align-top font-semibold">{d.name}</th>
                      <td className="py-2 text-ink-soft">{d.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
          <section className="grid gap-2">
            <h2 className="text-xl font-bold">{t("product.page.ingredients")}</h2>
            <p className="max-w-prose text-ink-soft">{p.ingredients}</p>
            {p.allergens && <p className="max-w-prose text-sm"><b>{t("product.page.allergens")}</b> {p.allergens}</p>}
          </section>
          {p.howToCook && (
            <section className="grid gap-2">
              <h2 className="text-xl font-bold">{t("product.page.howToCook")}</h2>
              <p className="max-w-prose text-ink-soft">{p.howToCook}</p>
            </section>
          )}
          <section className="grid gap-2">
            <h2 className="text-xl font-bold">{t("product.page.storage")}</h2>
            <p className="max-w-prose text-ink-soft">{p.storage} {t("product.page.bestBefore", { count: Math.round(p.shelfLifeDays / 30) })}</p>
            {/* Legal Metrology / FSSAI: seller, licence number and country of origin (Admin → Store info & banner → Legal & bank details) */}
            <p className="max-w-prose text-xs text-ink-soft">{t("product.page.legalInfo", { entity: LEGAL_ENTITY, address: store.address, fssai: legal.fssai || t("footer.toBeAdded"), origin: p.countryOfOrigin.trim().toLowerCase() === "india" ? t("product.page.india") : p.countryOfOrigin })}</p>
          </section>
        </div>

        <section className="card h-max overflow-hidden" aria-labelledby="nut">
          <h2 id="nut" className="border-b-4 border-ink px-5 py-3 text-xl font-bold">{t("product.page.nutrition")}</h2>
          {nutrition.length > 0 ? (
            <>
              <p className="border-b border-line px-5 py-2 text-xs text-ink-soft">{t("product.page.per100g")}</p>
              <table className="w-full text-sm">
                <tbody>
                  {nutrition.map((n) => (
                    <tr key={n.label} className="border-b border-line last:border-0">
                      <th scope="row" className={`px-5 py-2 text-left font-medium ${n.label.startsWith("of which") ? "pl-9 font-normal text-ink-soft" : ""}`}>{t.dyn(`product.nutrients.${nutrientKey(n.label)}`, undefined, n.label)}</th>
                      <td className="tnum px-5 py-2 text-right">{n.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : (
            <p className="px-5 py-4 text-sm text-ink-soft">{t("product.page.nutritionOnPack")}</p>
          )}
          <p className="border-t border-line px-5 py-3 text-xs text-ink-faint">{t("product.page.legalLine", { hsn: p.hsnCode })}</p>
        </section>
      </div>

      <section id="reviews" className="mt-14 grid gap-5">
        <h2 className="text-2xl font-bold">{t("product.reviews.title")}</h2>
        {p.reviews.length === 0 && <p className="text-ink-soft">{t("product.reviews.none")}</p>}
        {p.reviews.some((r) => r.photos.length) && (
          <div className="grid gap-2">
            <span className="text-sm font-semibold">{t("product.reviews.photos")}</span>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {p.reviews.flatMap((r) => r.photos.map((ph) => (
                <a key={ph.fileName} href={`/api/media/${ph.fileName}`} target="_blank" className="h-24 w-24 shrink-0 overflow-hidden rounded-lg border border-line">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/media/${ph.fileName}`} alt={t("product.reviews.photoAlt", { name: p.name })} loading="lazy" className="h-full w-full object-cover" />
                </a>
              )))}
            </div>
          </div>
        )}
        <ul className="grid gap-4 md:grid-cols-2">
          {[...p.reviews].sort((a, b) => b.photos.length - a.photos.length).map((r) => (
            <li key={r.id} className="card grid gap-1.5 p-5">
              <span className="text-grain-600" aria-label={t("common.ratingOutOf", { rating: r.rating })}>{"★".repeat(r.rating)}<span className="text-line">{"★".repeat(5 - r.rating)}</span></span>
              {r.title && <span className="font-semibold">{r.title}</span>}
              <p className="text-sm text-ink-soft">{r.body}</p>
              {r.photos.length > 0 && (
                <div className="flex gap-2">
                  {r.photos.map((ph) => (
                    <a key={ph.fileName} href={`/api/media/${ph.fileName}`} target="_blank" className="h-16 w-16 overflow-hidden rounded-md border border-line">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/api/media/${ph.fileName}`} alt={t("product.reviews.reviewPhotoAlt")} loading="lazy" className="h-full w-full object-cover" />
                    </a>
                  ))}
                </div>
              )}
              <span className="text-xs text-ink-faint">{r.user.name ?? t("product.reviews.customer")} · {formatDate(r.createdAt, locale)}{r.verifiedPurchase && <span className="ml-2 font-semibold text-leaf-700">{t("product.reviews.verified")}</span>}</span>
            </li>
          ))}
        </ul>
        <ReviewForm productId={p.id} loggedIn={!!session} photoPoints={settings.reviewPhotoPoints} />
      </section>
      <ProductExtras productId={p.id} slug={p.slug} name={p.name} preview={preview} />

      {fbt.length > 1 && <FrequentlyBoughtTogether items={fbt} />}

      {related.length > 1 && (
        <section className="mt-14 grid gap-5">
          <h2 className="text-2xl font-bold">{t("product.page.related")}</h2>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4 md:max-lg:[&>*:nth-child(n+4)]:hidden">
            {related.filter((r) => r.id !== p.id).slice(0, 4).map((r) => <ProductCard key={r.id} p={r} />)}
          </div>
        </section>
      )}

      <RecentlyViewed excludeId={p.id} className="mt-14" />
    </div>
  );
}
