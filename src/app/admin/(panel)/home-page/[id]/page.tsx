import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { countdownOffers, defaultConfig, isSectionType, parseSection, sectionState, SECTION_INFO, toIstInput } from "@/lib/content/homeSections";
import { landingPath } from "@/lib/marketing/landingPageRules";
import { pickerAssets } from "@/lib/content/media";
import { pageGuard } from "../../guard";
import { ActionForm } from "../../products/ActionForm";
import { deleteSection, duplicateSection, toggleSection } from "../../../homeActions";
import { SectionEditor } from "../SectionEditor";

export const metadata = { title: "Edit home section" };

const STATE = {
  live: { label: "Live", cls: "bg-leaf-100 text-leaf-800" },
  off: { label: "Off", cls: "bg-line text-ink-soft" },
  scheduled: { label: "Scheduled", cls: "bg-sky-100 text-ink" },
  ended: { label: "Ended", cls: "bg-red-50 text-red-800" },
};

export default async function EditHomeSection({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  await pageGuard("settings");
  const { id } = await params;
  const { created } = await searchParams;
  const row = await db.homeSection.findUnique({ where: { id } });
  if (!row || !isSectionType(row.type)) notFound();
  const parsed = parseSection(row);
  const [categories, products, offers, library] = await Promise.all([
    db.category.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
    db.product.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } }),
    row.type === "FLASH_SALE" ? countdownOffers() : Promise.resolve([]),
    row.type === "BANNER" || row.type === "TEXT" ? pickerAssets() : Promise.resolve([]),
  ]);
  const st = STATE[sectionState(row)];
  const page = row.pageId ? await db.landingPage.findUnique({ where: { id: row.pageId }, select: { id: true, title: true, slug: true } }) : null;
  const back = page ? { href: `/admin/landing-pages/${page.id}`, label: page.title } : { href: "/admin/home-page", label: "Home page builder" };
  const previewHref = page ? `${landingPath(page.slug)}?preview=1` : "/?previewSections=1";
  const name = row.title || SECTION_INFO[row.type].label;

  return (
    <div className="grid max-w-6xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href={back.href} className="text-sm text-leaf-700 underline">← {back.label}</Link>
          <h1 className="flex flex-wrap items-center gap-2 page-title">{name} <span className={`pill text-sm ${st.cls}`}>{st.label}</span></h1>
          <p className="text-sm text-ink-soft">{SECTION_INFO[row.type].label}: {SECTION_INFO[row.type].hint}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={previewHref} target="_blank" rel="noopener" className="btn-ghost">{page ? "Preview page" : "Preview home page"}</a>
          <ActionForm action={toggleSection}><input type="hidden" name="id" value={row.id} /><button className="btn-ghost">{row.isActive ? "Turn off" : "Turn on"}</button></ActionForm>
          <ActionForm action={duplicateSection}><input type="hidden" name="id" value={row.id} /><button className="btn-ghost">Duplicate</button></ActionForm>
          <ActionForm action={deleteSection} confirm={`Delete the section “${name}”? This can't be undone.`} className="max-w-xs">
            <input type="hidden" name="id" value={row.id} /><input type="hidden" name="from" value="editor" />
            <button className="btn-ghost text-red-700">Delete</button>
          </ActionForm>
        </div>
      </div>
      {created && <p role="status" className="text-sm text-leaf-700">{page ? "Section added at the bottom of the page. Set it up and save." : "Section added at the bottom of the page, switched off. Set it up, tick “Show on the home page” and save."}</p>}
      {!parsed && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">This section’s saved settings were invalid, so it’s hidden from customers. The form below starts from the defaults.</p>}

      <SectionEditor
        initial={{
          id: row.id, type: row.type, title: row.title ?? "", isActive: row.isActive,
          startsAt: toIstInput(row.startsAt), endsAt: toIstInput(row.endsAt),
          config: (parsed?.config ?? defaultConfig(row.type)) as Record<string, unknown>,
        }}
        categories={categories}
        products={products}
        offers={offers}
        pageName={page ? "this landing page" : "the home page"}
        library={library}
      />
    </div>
  );
}
