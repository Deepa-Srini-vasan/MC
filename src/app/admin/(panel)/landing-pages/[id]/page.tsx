import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { sectionState, toIstInput } from "@/lib/content/homeSections";
import { LP_LIMITS, PAGE_STATE, landingPath } from "@/lib/marketing/landingPageRules";
import { siteUrl } from "@/lib/core/site";
import { pageGuard } from "../../guard";
import { ActionForm } from "../../products/ActionForm";
import { Icon } from "../../icons";
import { SectionList } from "../../home-page/SectionList";
import { deleteLandingPage, duplicateLandingPage, saveLandingPage } from "../../../landingPageActions";

export const metadata = { title: "Edit landing page" };

export default async function EditLandingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string; deleted?: string }> }) {
  await pageGuard("settings");
  const { id } = await params;
  const { created, deleted } = await searchParams;
  const page = await db.landingPage.findUnique({ where: { id }, include: { sections: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] } } });
  if (!page) notFound();
  const now = new Date();
  const st = PAGE_STATE[sectionState(page, now)];
  const url = `${siteUrl()}${landingPath(page.slug)}`;
  const live = page.sections.filter((s) => sectionState(s, now) === "live").length;

  return (
    <div className="grid max-w-4xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/admin/landing-pages" className="text-sm text-leaf-700 underline">← Landing pages</Link>
          <h1 className="flex flex-wrap items-center gap-2 page-title">{page.title} <span className={`pill text-sm ${st.cls}`}>{st.label}</span></h1>
          <p className="text-sm text-ink-soft break-all">{url}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`${landingPath(page.slug)}?preview=1`} target="_blank" rel="noopener" className="btn-ghost"><Icon name="external" className="h-4 w-4" /> Preview page</a>
          <ActionForm action={duplicateLandingPage}><input type="hidden" name="id" value={page.id} /><button className="btn-ghost">Duplicate</button></ActionForm>
          <ActionForm action={deleteLandingPage} confirm={`Delete the landing page “${page.title}” and its sections? Links to it will stop working. This can't be undone.`} className="max-w-xs">
            <input type="hidden" name="id" value={page.id} /><button className="btn-ghost text-red-700">Delete</button>
          </ActionForm>
        </div>
      </div>
      {created && <p role="status" className="text-sm text-leaf-700">Page created with a banner and a products section. Edit them below, then tick “Published” and save.</p>}
      {deleted && <p role="status" className="text-sm text-leaf-700">Section deleted.</p>}

      <section className="card p-5" aria-labelledby="settings-h">
        <h2 id="settings-h" className="mb-3 font-bold">Page settings</h2>
        <ActionForm action={saveLandingPage} className="grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="id" value={page.id} />
          <div className="grid gap-1">
            <label htmlFor="title" className="label">Name</label>
            <input id="title" name="title" required minLength={3} maxLength={LP_LIMITS.titleMax} defaultValue={page.title} className="input" />
          </div>
          <div className="grid gap-1">
            <label htmlFor="slug" className="label">Web address</label>
            <div className="flex items-center gap-1 text-sm"><span className="text-ink-faint">{landingPath("")}</span><input id="slug" name="slug" required maxLength={LP_LIMITS.slugMax} pattern="[a-z0-9]+(-[a-z0-9]+)*" defaultValue={page.slug} className="input" /></div>
            <p className="text-xs text-ink-soft">Changing it breaks links already shared.</p>
          </div>
          <div className="grid gap-1">
            <label htmlFor="metaTitle" className="label">Title on Google (optional)</label>
            <input id="metaTitle" name="metaTitle" maxLength={LP_LIMITS.metaTitleMax} defaultValue={page.metaTitle ?? ""} className="input" placeholder="the page name" />
          </div>
          <div className="grid gap-1">
            <label htmlFor="metaDescription" className="label">Description on Google and in shared links (optional)</label>
            <textarea id="metaDescription" name="metaDescription" maxLength={LP_LIMITS.metaDescriptionMax} rows={2} defaultValue={page.metaDescription ?? ""} className="input" placeholder="taken from the first banner or text if empty" />
          </div>
          <div className="grid gap-1">
            <label htmlFor="startsAt" className="label">Show from (India time, optional)</label>
            <input id="startsAt" name="startsAt" type="datetime-local" defaultValue={toIstInput(page.startsAt)} className="input" />
          </div>
          <div className="grid gap-1">
            <label htmlFor="endsAt" className="label">Hide after (India time, optional)</label>
            <input id="endsAt" name="endsAt" type="datetime-local" defaultValue={toIstInput(page.endsAt)} className="input" />
          </div>
          <div className="grid gap-2 text-sm sm:col-span-2">
            <label className="flex items-center gap-2"><input type="checkbox" name="showTitle" defaultChecked={page.showTitle} className="accent-leaf-700" /> Show the page name as a heading at the top (leave off when the first banner already says it)</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="noIndex" defaultChecked={page.noIndex} className="accent-leaf-700" /> Hide from Google (for pages used only in ads or messages)</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="isActive" defaultChecked={page.isActive} className="accent-leaf-700" /> <b>Published</b>: customers can open it (inside the dates above, if set)</label>
          </div>
          <p className="text-xs text-ink-soft sm:col-span-2">Unpublished, scheduled and ended pages show “page not found” to customers; staff can always use Preview.</p>
          <div className="sm:col-span-2"><button className="btn-primary">Save page settings</button></div>
        </ActionForm>
      </section>

      <section className="grid gap-3" aria-labelledby="sections-h">
        <div>
          <h2 id="sections-h" className="text-lg font-bold">Sections</h2>
          <p className="text-xs text-ink-soft">{page.sections.length} section{page.sections.length === 1 ? "" : "s"}, {live} showing (at most {LP_LIMITS.maxSections}). Preview also shows hidden sections, outlined, to staff only.</p>
        </div>
        <SectionList rows={page.sections} pageId={page.id} now={now} />
      </section>
    </div>
  );
}
