import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/core/db";
import { eligiblePacks, isBundleLive } from "@/lib/catalog/bundles";
import { describeBoxText } from "@/components/boxes/describeBox";
import { getT, getLocale } from "@/i18n/server";
import { localeAlternates, ogLocale } from "@/i18n/seo";
import { requireStaff } from "@/lib/auth/auth";
import { BoxBuilder } from "@/components/boxes/BoxBuilder";
import { JsonLd, breadcrumbLd } from "@/components/JsonLd";
import { siteUrl } from "@/lib/core/site";
import { BUILD_A_BOX } from "@/lib/core/features";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

/** Live boxes for everyone; with ?preview=1, staff who manage products also see switched-off or scheduled ones. */
async function load(slug: string, preview: boolean) {
  const b = await db.bundle.findUnique({ where: { slug } });
  if (!b) return null;
  if (isBundleLive(b)) return { b, preview: false };
  if (preview && (await requireStaff("products"))) return { b, preview: true };
  return null;
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const r = await load((await params).slug, (await searchParams).preview === "1");
  if (!r) return {};
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const description = `${describeBoxText(t, r.b)}. ${r.b.description ?? ""}`.trim();
  return {
    title: r.b.name,
    description,
    alternates: await localeAlternates(`/boxes/${r.b.slug}`, locale),
    openGraph: { type: "website", title: r.b.name, description, url: `/boxes/${r.b.slug}`, locale: ogLocale(locale) },
    // A box being edited (?edit=…) or previewed is not a page of its own.
    robots: { index: !r.preview, follow: true },
  };
}

export default async function BoxPage({ params, searchParams }: Props) {
  if (!BUILD_A_BOX) notFound();
  const sp = await searchParams;
  const r = await load((await params).slug, sp.preview === "1");
  if (!r) notFound();
  const { b, preview } = r;
  const [packs, t] = await Promise.all([eligiblePacks(b), getT()]);
  const editKey = typeof sp.edit === "string" && /^[A-Za-z0-9_-]{6,40}$/.test(sp.edit) ? sp.edit : null;

  return (
    <div className="wrap grid gap-6 py-8 sm:py-10">
      <JsonLd data={breadcrumbLd(siteUrl(), [[t("common.home"), "/"], [t("boxes.list.crumb"), "/boxes"], [b.name, `/boxes/${b.slug}`]])} />
      <nav aria-label={t("boxes.list.breadcrumb")} className="text-sm text-ink-soft">
        <Link href="/" className="hover:text-leaf-700">{t("common.home")}</Link> / <Link href="/boxes" className="hover:text-leaf-700">{t("boxes.list.crumb")}</Link> / <span className="text-ink">{b.name}</span>
      </nav>
      {preview && <p role="status" className="rounded-2xl border-2 border-dashed border-grain-300 bg-grain-50 px-4 py-3 text-sm font-semibold">{t("boxes.page.preview")}</p>}
      {packs.length === 0 ? (
        <div className="card grid justify-items-center gap-3 p-10 text-center">
          <h1 className="font-display text-2xl font-bold">{b.name}</h1>
          <p>{t("boxes.page.empty")}</p>
          <Link href="/boxes" className="btn-ghost">{t("boxes.page.allBoxes")}</Link>
        </div>
      ) : (
        <BoxBuilder
          // A fresh builder when switching to editing another box (same page, new ?edit=…).
          key={editKey ?? "new"}
          bundle={{ id: b.id, slug: b.slug, name: b.name, description: b.description, image: b.image, pricing: b.pricing, value: b.value, boxSize: b.boxSize, maxPerItem: b.maxPerItem }}
          // Stock is only needed to stop the steppers; never show more than a box can hold.
          packs={packs.map((p) => ({ ...p, stock: Math.min(p.stock, b.boxSize) }))}
          editKey={editKey}
          disabled={preview}
        />
      )}
    </div>
  );
}
