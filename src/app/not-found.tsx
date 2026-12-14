import Link from "next/link";
import type { Metadata } from "next";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { CartDrawer } from "@/components/CartDrawer";
import { I18nProvider } from "@/i18n/client";
import { getLocale, getT } from "@/i18n/server";
import { messagesFor } from "@/i18n/dictionaries";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("common.notFound.metaTitle"), robots: { index: false } };
}

/** Any unknown address (and notFound() without a closer not-found page): the storefront, with a way back. */
export default async function NotFound() {
  const [locale, t] = await Promise.all([getLocale(), getT()]);
  return (
    <I18nProvider locale={locale} messages={messagesFor(locale)}>
      <div className="theme-organic min-h-screen">
        <SiteHeader />
        <main className="wrap relative isolate grid justify-items-center gap-5 overflow-hidden py-24 text-center sm:py-32">
          <svg aria-hidden className="pointer-events-none absolute left-1/2 top-6 -z-10 h-[420px] w-[420px] -translate-x-1/2 text-leaf-100" viewBox="0 0 200 200">
            <path fill="currentColor" d="M44 -61C57 -51 67 -37 72 -21 77 -5 76 13 69 28 62 44 49 57 33 65 17 73 -3 76 -21 71 -39 66 -55 53 -65 37 -75 21 -79 1 -74 -17 -69 -35 -55 -51 -39 -61 -23 -71 -6 -76 10 -74 26 -72 31 -71 44 -61Z" transform="translate(100 100)" />
          </svg>
          <span className="eyebrow">{t("common.notFound.eyebrow")}</span>
          <p aria-hidden className="font-display text-7xl font-semibold text-leaf-700 sm:text-8xl">404</p>
          <h1 className="text-3xl sm:text-4xl">{t("common.notFound.title")}</h1>
          <span className="rule" aria-hidden />
          <p className="max-w-md text-lg text-ink-soft">{t("common.notFound.text")}</p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Link href="/" className="btn-primary px-7 py-3">{t("common.notFound.home")}</Link>
            <Link href="/c/all" className="btn-ghost px-7 py-3">{t("common.notFound.shop")}</Link>
          </div>
        </main>
        <SiteFooter />
        <CartDrawer />
      </div>
    </I18nProvider>
  );
}
