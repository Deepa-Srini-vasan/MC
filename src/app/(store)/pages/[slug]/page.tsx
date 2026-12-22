import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { resolveOldPath } from "@/lib/content/redirects";
import { requireStaff } from "@/lib/auth/auth";
import { activeHomeSections, allHomeSections } from "@/lib/content/homeSections";
import { isPageLive, landingPageBySlug, landingPath, metaDescriptionFor, pageSummary } from "@/lib/marketing/landingPages";
import { BRAND } from "@/lib/core/site";
import { HomeSections } from "@/components/home/HomeSections";

/**
 * A landing page built on Admin → Content → Landing pages, from the home page's section blocks.
 * Customers see it only while it's published and inside its dates; ?preview=1 shows it (and its hidden
 * sections, outlined) to staff who can edit it.
 */
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

async function load({ params, searchParams }: Props) {
  const { slug } = await params;
  const page = /^[a-z0-9-]{1,60}$/.test(slug) ? await landingPageBySlug(slug) : null;
  if (!page) return null;
  const preview = (await searchParams).preview === "1" && !!(await requireStaff("settings"));
  if (!preview && !isPageLive(page)) return null;
  return { page, preview };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const l = await load(props);
  if (!l) return { title: "Page not found", robots: { index: false } };
  const { page, preview } = l;
  const { text, image } = pageSummary(await activeHomeSections(new Date(), page.id));
  const title = page.metaTitle || page.title;
  const description = metaDescriptionFor(page.metaDescription, text) || undefined;
  const path = landingPath(page.slug);
  return {
    title,
    description,
    alternates: { canonical: path },
    robots: page.noIndex || preview ? { index: false, follow: !preview } : undefined,
    openGraph: { type: "website", url: path, siteName: BRAND, title, description, images: [{ url: image ?? "/brand/nutri-foodzee-logo.png" }] },
    twitter: { card: image ? "summary_large_image" : "summary" },
  };
}

export default async function LandingPage(props: Props) {
  const l = await load(props);
  if (!l) {
    // The old store's /pages/<handle> (about us, contact…): forward it if a redirect is set up.
    const old = await resolveOldPath(`/pages/${(await props.params).slug}`);
    if (old) (old.permanent ? permanentRedirect : redirect)(old.to);
    notFound();
  }
  const { page, preview } = l;
  const sections = preview ? await allHomeSections(new Date(), page.id) : await activeHomeSections(new Date(), page.id);
  return (
    <>
      {preview && !isPageLive(page) && (
        <p role="status" className="bg-[#c2502b] px-4 py-2 text-center text-sm font-bold text-white">
          Preview: this page isn&rsquo;t live, so customers see &ldquo;page not found&rdquo;. Publish it on Admin → Landing pages.
        </p>
      )}
      {page.showTitle ? (
        <div className="mx-auto max-w-6xl px-4 pb-2 pt-8"><h1 className="font-display text-3xl font-bold text-leaf-800 sm:text-4xl">{page.title}</h1></div>
      ) : (
        <h1 className="sr-only">{page.title}</h1>
      )}
      {sections.length ? <HomeSections sections={sections} preview={preview} /> : (
        <p className="mx-auto max-w-6xl px-4 py-16 text-center text-ink-soft">{preview ? "This page has no sections yet." : ""}</p>
      )}
    </>
  );
}
