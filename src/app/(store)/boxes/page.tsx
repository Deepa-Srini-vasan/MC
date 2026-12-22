import Link from "next/link";
import type { Metadata } from "next";
import { liveBundles, eligiblePacks } from "@/lib/catalog/bundles";
import { describeBoxText } from "@/components/boxes/describeBox";
import { getT, getLocale } from "@/i18n/server";
import { localeAlternates, ogLocale } from "@/i18n/seo";
import { BoxArt } from "@/components/boxes/BoxArt";
import { Sparkle } from "@/components/story/Scenery";
import { JsonLd, breadcrumbLd } from "@/components/JsonLd";
import { siteUrl } from "@/lib/core/site";
import { BUILD_A_BOX } from "@/lib/core/features";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const title = t("boxes.list.title");
  const description = t("boxes.list.description");
  return {
    title,
    description,
    alternates: await localeAlternates("/boxes", locale),
    openGraph: { type: "website", title, description, url: "/boxes", locale: ogLocale(locale) },
  };
}

export default async function BoxesPage() {
  if (!BUILD_A_BOX) notFound();
  const [bundles, t] = await Promise.all([liveBundles(), getT()]);
  const counts = await Promise.all(bundles.map((b) => eligiblePacks(b).then((p) => p.length)));
  const shown = bundles.map((b, i) => ({ b, count: counts[i] })).filter((x) => x.count > 0);

  return (
    <div className="wrap grid gap-8 py-8 sm:py-12">
      <JsonLd data={breadcrumbLd(siteUrl(), [[t("common.home"), "/"], [t("boxes.list.crumb"), "/boxes"]])} />
      <nav aria-label={t("boxes.list.breadcrumb")} className="text-sm text-ink-soft">
        <Link href="/" className="hover:text-leaf-700">{t("common.home")}</Link> / <span className="text-ink">{t("boxes.list.crumb")}</span>
      </nav>

      <header className="storybook-card grid justify-items-center gap-3 px-6 py-8 text-center sm:px-12">
        <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-[.22em] text-grain-700">
          <Sparkle className="h-3 w-3" color="#d4931a" /> {t("boxes.list.kicker")} <Sparkle className="h-3 w-3" color="#d4931a" />
        </span>
        <h1 className="font-display text-3xl font-bold sm:text-4xl">{t("boxes.list.title")}</h1>
        <p className="max-w-xl text-ink-soft">{t("boxes.list.intro")}</p>
      </header>

      {shown.length === 0 ? (
        <div className="card grid justify-items-center gap-3 p-10 text-center">
          <p className="font-semibold">{t("boxes.list.none")}</p>
          <Link href="/c/all" className="btn-primary">{t("boxes.list.shop")}</Link>
        </div>
      ) : (
        <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map(({ b, count }, i) => (
            <li key={b.id} className="group flex flex-col overflow-hidden rounded-[28px] border-2 border-line bg-white p-2.5 shadow-[0_10px_24px_-18px_rgba(43,35,80,.45)] transition hover:-translate-y-1 hover:border-leaf-200">
              <Link href={`/boxes/${b.slug}`} tabIndex={-1} aria-hidden className="block">
                <BoxArt name={b.name} image={b.image} boxSize={b.boxSize} index={i} />
              </Link>
              <div className="flex flex-1 flex-col gap-2 p-3 pt-4">
                <span className="self-start -rotate-2 rounded-full bg-candy-500 px-3 py-1 text-sm font-extrabold text-white shadow">{describeBoxText(t, b)}</span>
                <h2 className="font-display text-xl font-bold leading-snug">
                  <Link href={`/boxes/${b.slug}`} className="group-hover:text-leaf-700">{b.name}</Link>
                </h2>
                {b.description && <p className="text-sm text-ink-soft">{b.description}</p>}
                <p className="text-xs font-semibold text-ink-faint">
                  {t("boxes.list.packsToChoose", { count })}{b.maxPerItem > 0 ? ` · ${t("boxes.list.maxEach", { count: b.maxPerItem })}` : ""}
                </p>
                <Link href={`/boxes/${b.slug}`} className="btn-primary mt-auto w-full" aria-label={t("boxes.list.startLabel", { name: b.name })}>{t("boxes.list.start")}</Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
