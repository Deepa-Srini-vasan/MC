import { localizeCategories } from "@/lib/core/translate";
import Image from "next/image";
import Link from "next/link";
import { db } from "@/lib/core/db";
import { listProducts, liveCategoryWhere, visibleProductWhere } from "@/lib/catalog/catalog";
import { getSettings } from "@/lib/core/settings";
import { ProductCard } from "@/components/ProductCard";
import { ProductImage } from "@/components/ProductImage";
import { Bunting, Sparkle } from "@/components/story/Scenery";
import { RecentlyViewed } from "@/components/recent/RecentlyViewed";
import type { Metadata } from "next";
import { JsonLd } from "@/components/JsonLd";
import { siteUrl, BRAND } from "@/lib/core/site";
import { getStoreContent } from "@/lib/content/storeContent";
import { requireStaff } from "@/lib/auth/auth";
import { activeHomeSections, allHomeSections, countHomeSections } from "@/lib/content/homeSections";
import { HomeSections } from "@/components/home/HomeSections";
import { getLocale, getT } from "@/i18n/server";
import { localeAlternates, ogLocale } from "@/i18n/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const title = t("home.meta.title");
  const description = t("home.meta.description");
  return {
    title: { absolute: title },
    description,
    alternates: await localeAlternates("/"),
    openGraph: {
      type: "website", url: "/", siteName: BRAND, title, description, locale: ogLocale(locale),
      images: [{ url: "/brand/nutri-foodzee-logo.png", alt: t("home.meta.ogAlt") }],
    },
    twitter: { card: "summary", images: ["/brand/nutri-foodzee-logo.png"] },
  };
}

// Text for each chapter lives in the dictionary (home.classic.chapter1…3).
const CHAPTERS = [
  { key: "chapter1", img: "/story/fields.webp" },
  { key: "chapter2", img: "/story/princess.webp" },
  { key: "chapter3", img: "/story/village.webp" },
] as const;

const PROMISES = ["millets", "maida", "palm", "msg", "fibre", "veg"] as const;

const MEDALLION = ["bg-leaf-100", "bg-grain-100", "bg-[#f6dccf]", "bg-[#e7ecd6]", "bg-[#f3e5c4]", "bg-[#dfe9dc]"];

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // ?previewSections=1 shows switched-off and scheduled sections too, to staff who can edit them.
  const preview = (await searchParams).previewSections === "1" && !!(await requireStaff("settings"));
  const sections = preview ? await allHomeSections() : await activeHomeSections();
  // No rows at all in Admin → Home page builder (never set up, or all deleted): the original hand-built page.
  const built = sections.length > 0 || (await countHomeSections()) > 0;

  const base = siteUrl();
  const contact = await getStoreContent();
  const orgLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: BRAND,
    legalName: "MM Nutri Foodzee Pvt Ltd",
    url: `${base}/`,
    logo: `${base}/brand/nutri-foodzee-logo.png`,
    address: { "@type": "PostalAddress", addressLocality: "Tiruchengode", addressRegion: "Tamil Nadu", addressCountry: "IN" },
    ...(contact.phone || contact.email
      ? { contactPoint: { "@type": "ContactPoint", contactType: "customer service", areaServed: "IN", ...(contact.phone ? { telephone: contact.phone } : {}), ...(contact.email ? { email: contact.email } : {}) } }
      : {}),
  };
  const siteLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: BRAND,
    url: `${base}/`,
    potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: `${base}/search?q={search_term_string}` }, "query-input": "required name=search_term_string" },
  };

  return (
    <>
      <JsonLd data={orgLd} />
      <JsonLd data={siteLd} />
      <Lead />
      {preview && (
        <p role="status" className="wrap mt-6 rounded-2xl bg-[#c2502b] px-4 py-2 text-center text-sm font-bold text-white">
          Staff preview: sections customers can’t see right now are outlined. <Link href="/admin/home-page" className="underline">Back to the builder</Link>
        </p>
      )}
      {built ? <HomeSections sections={sections} preview={preview} /> : <ClassicSections />}
      <RecentlyViewed className="wrap py-16" />
    </>
  );
}

/** Opening section: just the millet valley picture, shown whole. The heading stays for screen readers and search engines. */
async function Lead() {
  const t = await getT();
  return (
    <section className="relative aspect-[1678/937] w-full overflow-hidden">
      <h1 className="sr-only">{t("home.lead.title")}</h1>
      {/* WebP copies of the client's valley painting (original in design/): 0.6 MB full size, 0.3 MB on phones. */}
      <picture>
        <source media="(max-width: 768px)" srcSet="/world/bg-1200.webp" type="image/webp" />
        <source srcSet="/world/bg.webp" type="image/webp" />
        <img src="/world/bg.webp" alt="" fetchPriority="high" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
      </picture>
    </section>
  );
}

/** The hand-built layout from before the home page builder; shown only while no sections exist. */
async function ClassicSections() {
  const [categories, bestSellers, combos, settings, t] = await Promise.all([
    db.category.findMany({ where: liveCategoryWhere, orderBy: { sortOrder: "asc" }, include: { products: { where: visibleProductWhere(), take: 1, select: { name: true, imageColor: true, imageUrl: true } } } }).then((rows) => localizeCategories(rows)),
    listProducts({ bestSellers: true }),
    listProducts({ combo: true }),
    getSettings(),
    getT(),
  ]);
  return (
    <>
      <section className="relative">
        <div className="wrap relative pt-12 sm:pt-16">
          <div className="storybook-card mx-auto grid max-w-3xl justify-items-center gap-4 px-6 py-8 text-center sm:px-12 sm:py-10">
            <span className="flex items-center gap-2 text-sm font-bold uppercase tracking-[.22em] text-grain-700">
              <Sparkle className="h-3.5 w-3.5" color="#d4931a" /> {t("home.classic.onceUpon")} <Sparkle className="h-3.5 w-3.5" color="#d4931a" />
            </span>
            <h1 className="text-4xl leading-[1.05] text-ink sm:text-6xl">{t("home.classic.title")}</h1>
            <p className="max-w-xl text-lg font-semibold text-ink-soft">
              {t("home.classic.intro")}
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <Link href="/c/all" className="btn-primary px-7 py-3.5 text-base">{t("home.classic.visitPantry")}</Link>
              <a href="#story" className="btn-ghost px-7 py-3.5 text-base">{t("home.classic.readStory")}</a>
            </div>
          </div>
        </div>
      </section>

      {/* The story, in three chapters */}
      <section id="story" className="wrap grid scroll-mt-28 gap-16 py-16 sm:gap-24 sm:py-24">
        {CHAPTERS.map((c, i) => (
          <article key={c.key} className={`grid items-center gap-8 md:grid-cols-2 md:gap-14 ${i % 2 ? "md:[&>figure]:order-2" : ""}`}>
            <figure className="relative">
              <div className="relative aspect-[5/4] overflow-hidden rounded-[32px] border-4 border-white shadow-[0_24px_50px_-26px_rgba(58,39,23,.6)] ring-1 ring-grain-300">
                <Image src={c.img} alt={t(`home.classic.${c.key}.alt`)} fill sizes="(min-width: 768px) 50vw, 100vw" className="object-cover" />
              </div>
              <Sparkle className={`absolute -top-3 ${i % 2 ? "-left-3" : "-right-3"} h-8 w-8 animate-twinkle`} color="#eab12f" />
            </figure>
            <div className="grid content-center gap-4">
              <span className="font-display text-sm font-semibold uppercase tracking-[.22em] text-grain-700">{t(`home.classic.${c.key}.label`)}</span>
              <h2 className="text-3xl leading-tight sm:text-4xl">{t(`home.classic.${c.key}.title`)}</h2>
              <p className="text-lg leading-relaxed text-ink-soft first-letter:float-left first-letter:mr-2 first-letter:font-display first-letter:text-6xl first-letter:font-semibold first-letter:leading-[.85] first-letter:text-leaf-700">
                {t(`home.classic.${c.key}.text`)}
              </p>
            </div>
          </article>
        ))}
      </section>

      {/* Royal promises */}
      <section className="relative overflow-hidden bg-leaf-800 text-white">
        <Bunting />
        <div className="wrap grid items-center gap-10 py-14 md:grid-cols-[.9fr_1.1fr]">
          <div className="grid content-start gap-4">
            <span className="text-sm font-bold uppercase tracking-[.22em] text-grain-300">{t("home.classic.promiseEyebrow")}</span>
            <h2 className="text-3xl text-white sm:text-4xl">{t("home.classic.promiseTitle")}</h2>
            <div className="relative mt-2 aspect-[24/17] max-w-sm overflow-hidden rounded-[24px] ring-2 ring-grain-300/60">
              <Image src="/story/friends.webp" alt={t("home.classic.friendsAlt")} fill sizes="384px" className="object-cover" />
            </div>
          </div>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {PROMISES.map((p) => (
              <li key={p} className="grid content-start gap-1.5 rounded-[22px] border border-white/15 bg-white/5 p-4">
                <Sparkle className="h-5 w-5" color="#f7cc6a" />
                <span className="font-display text-lg font-semibold leading-tight text-grain-100">{t(`home.classic.promises.${p}.t`)}</span>
                <span className="text-sm text-leaf-100">{t(`home.classic.promises.${p}.d`)}</span>
              </li>
            ))}
          </ul>
        </div>
        <Bunting />
      </section>

      {/* Treasures of the kingdom (categories) */}
      <section className="wrap py-16">
        <div className="mb-10 grid justify-items-center gap-2 text-center">
          <span className="text-sm font-bold uppercase tracking-[.22em] text-grain-700">{t("home.classic.pantryEyebrow")}</span>
          <h2 className="text-3xl sm:text-4xl">{t("home.classic.pantryTitle")}</h2>
          <p className="font-semibold text-ink-soft">{t("home.classic.pantryText")}</p>
        </div>
        <div className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-6">
          {categories.map((c, i) => (
            <Link key={c.id} href={`/c/${c.slug}`} className="group grid justify-items-center gap-3 text-center">
              <span className={`grid aspect-square w-full max-w-[170px] place-items-center rounded-full p-5 ring-2 ring-grain-300 ring-offset-4 ring-offset-paper transition group-hover:-translate-y-1 group-hover:ring-grain-500 ${MEDALLION[i % MEDALLION.length]}`}>
                <ProductImage name={c.name} color={c.products[0]?.imageColor ?? "#5b8c32"} imageUrl={c.products[0]?.imageUrl} label={t("home.sections.shopNow")} bare />
              </span>
              <span className="font-display text-lg font-semibold leading-tight group-hover:text-leaf-700">{c.name}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="wrap pb-16">
        <div className="mb-6 flex items-end justify-between gap-4">
          <div className="grid gap-1">
            <span className="text-sm font-bold uppercase tracking-[.22em] text-grain-700">{t("home.classic.lovedEyebrow")}</span>
            <h2 className="text-3xl sm:text-4xl">{t("home.classic.favouritesTitle")}</h2>
          </div>
          <Link href="/c/all" className="font-bold text-leaf-700 hover:underline">{t("home.classic.seeAll")}</Link>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
          {bestSellers.slice(0, 8).map((p) => <ProductCard key={p.id} p={p} />)}
        </div>
      </section>

      {combos.length > 0 && (
        <section className="wrap pb-16">
          <div className="mb-6 grid gap-1">
            <span className="text-sm font-bold uppercase tracking-[.22em] text-grain-700">{t("home.classic.feastEyebrow")}</span>
            <h2 className="text-3xl sm:text-4xl">{t("home.classic.hampersTitle")}</h2>
            <p className="font-semibold text-ink-soft">{t("home.classic.hampersText")}</p>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
            {combos.map((p) => <ProductCard key={p.id} p={p} />)}
          </div>
        </section>
      )}

      {/* Subscription: lanterns from the festival tree */}
      <section className="wrap">
        <div className="relative grid overflow-hidden rounded-[36px] bg-[#2a2148] text-white md:grid-cols-[1.2fr_.8fr]">
          <div className="relative z-10 grid content-center gap-4 p-8 sm:p-12">
            <span className="text-sm font-bold uppercase tracking-[.22em] text-grain-300">{t("home.classic.deliveryEyebrow")}</span>
            <h2 className="text-3xl text-white sm:text-4xl">{t("home.classic.deliveryTitle")}</h2>
            <p className="max-w-lg text-lg text-[#e9e2f7]">{t("home.classic.deliveryText", { pct: settings.subscriptionDiscountPct })}</p>
            <Link href="/c/kids-health-mix" className="btn-accent justify-self-start px-7 py-3.5 text-base">{t("home.classic.startSubscription")}</Link>
          </div>
          <div className="relative min-h-56">
            <Image src="/story/lanterns.webp" alt={t("home.classic.lanternsAlt")} fill sizes="(min-width: 768px) 40vw, 100vw" className="object-cover" />
            <div className="absolute inset-0 bg-gradient-to-r from-[#2a2148] via-[#2a2148]/30 to-transparent md:via-transparent" />
          </div>
        </div>
      </section>
    </>
  );
}
