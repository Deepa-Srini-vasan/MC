import Link from "next/link";
import type { Metadata } from "next";
import { getT, getLocale } from "@/i18n/server";
import { localeAlternates, ogLocale } from "@/i18n/seo";
import { JsonLd, breadcrumbLd } from "@/components/JsonLd";
import { Sparkle } from "@/components/story/Scenery";
import { siteUrl, BRAND } from "@/lib/core/site";
import { publishedFaqs } from "@/lib/content/faq";
import { markdownToText, renderMarkdown } from "@/lib/core/markdown";
import { getStoreContent, telHref, waHref } from "@/lib/content/storeContent";
import { FaqList } from "./FaqList";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const title = t("faq.metaTitle");
  const description = t("faq.metaDesc");
  return {
    title,
    description,
    alternates: await localeAlternates("/faq", locale),
    openGraph: { type: "website", title, description, url: "/faq", siteName: BRAND, locale: ogLocale(locale) },
  };
}

export default async function FaqPage() {
  const [t, locale, c] = await Promise.all([getT(), getLocale(), getStoreContent()]);
  const groups = await publishedFaqs(locale);
  const all = groups.flatMap((g) => g.items);
  const wa = waHref(c.whatsapp);

  // Google's FAQ rich result: plain-text answers.
  const faqLd = all.length
    ? {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: all.map((q) => ({ "@type": "Question", name: q.question, acceptedAnswer: { "@type": "Answer", text: markdownToText(q.answer, 1000) } })),
      }
    : null;

  return (
    <div className="wrap grid gap-8 py-8 sm:py-12">
      <JsonLd data={breadcrumbLd(siteUrl(), [[t("common.home"), "/"], [t("faq.crumb"), "/faq"]])} />
      {faqLd && <JsonLd data={faqLd} />}
      <nav aria-label={t("faq.breadcrumb")} className="text-sm text-ink-soft">
        <Link href="/" className="hover:text-leaf-700">{t("common.home")}</Link> / <span className="text-ink">{t("faq.crumb")}</span>
      </nav>

      <header className="storybook-card grid justify-items-center gap-3 px-6 py-8 text-center sm:px-12">
        <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-[.22em] text-grain-700">
          <Sparkle className="h-3 w-3" color="#d4931a" /> {t("faq.kicker")} <Sparkle className="h-3 w-3" color="#d4931a" />
        </span>
        <h1 className="text-4xl sm:text-5xl">{t("faq.title")}</h1>
        <p className="max-w-xl font-semibold text-ink-soft">{t("faq.intro")}</p>
      </header>

      {all.length === 0 ? (
        <div className="storybook-card grid justify-items-center gap-3 px-6 py-12 text-center">
          <p className="font-display text-2xl">{t("faq.emptyTitle")}</p>
          <p className="text-ink-soft">{t("faq.emptyBody")}</p>
        </div>
      ) : (
        <FaqList
          groups={groups.map((g) => ({
            category: g.category,
            label: t(`faq.cat.${g.category}`),
            items: g.items.map((q) => ({ id: q.id, question: q.question, text: markdownToText(q.answer, 4000), answer: renderMarkdown(q.answer) })),
          }))}
        />
      )}

      <section aria-labelledby="faq-still" className="storybook-card grid justify-items-center gap-3 px-6 py-8 text-center">
        <h2 id="faq-still" className="text-2xl">{t("faq.stillTitle")}</h2>
        <p className="text-ink-soft">{t("faq.stillBody")}</p>
        <div className="flex flex-wrap justify-center gap-3">
          {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="btn-primary">{t("faq.whatsapp")}</a>}
          {c.phone && <a href={telHref(c.phone)} className="btn-ghost">{t("faq.call", { phone: c.phone })}</a>}
          {c.email && <a href={`mailto:${c.email}`} className="btn-ghost">{t("faq.email")}</a>}
          <Link href="/track" className="btn-ghost">{t("faq.track")}</Link>
        </div>
      </section>
    </div>
  );
}
