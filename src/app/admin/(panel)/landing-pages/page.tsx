import Link from "next/link";
import { db } from "@/lib/core/db";
import { istDateTime, sectionState } from "@/lib/content/homeSections";
import { LP_LIMITS, PAGE_STATE, landingPath } from "@/lib/marketing/landingPageRules";
import { pageGuard } from "../guard";
import { ActionForm } from "../products/ActionForm";
import { createLandingPage, deleteLandingPage } from "../../landingPageActions";
import { RowActions } from "../RowActions";
import { switchLandingPage } from "../../switchActions";

export const metadata = { title: "Landing pages" };


export default async function LandingPages({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  await pageGuard("settings");
  const { deleted } = await searchParams;
  const now = new Date();
  const pages = await db.landingPage.findMany({ orderBy: { updatedAt: "desc" }, include: { _count: { select: { sections: true } } } });

  return (
    <div className="grid max-w-4xl gap-6">
      <div>
        <h1 className="page-title">Landing pages</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Standalone pages for ads, festivals and campaigns, at {landingPath("your-page")}. Build them from the same sections as the home page:
          banners, products, flash sales, reviews, recipes, sign-up and text. Use a page&rsquo;s link in ads and WhatsApp broadcasts; add utm tags to see its sales under Reports → Sales by campaign.
        </p>
      </div>
      {deleted && <p role="status" className="text-sm text-leaf-700">Landing page deleted.</p>}

      <section className="card grid gap-3 p-5" aria-labelledby="new-h">
        <h2 id="new-h" className="font-bold">New landing page</h2>
        <ActionForm action={createLandingPage} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div className="grid gap-1">
            <label htmlFor="lp-title" className="label">Name</label>
            <input id="lp-title" name="title" required minLength={3} maxLength={LP_LIMITS.titleMax} className="input" placeholder="e.g. Pongal millet sale" />
          </div>
          <div className="grid gap-1">
            <label htmlFor="lp-slug" className="label">Web address (optional)</label>
            <div className="flex items-center gap-1 text-sm"><span className="text-ink-faint">{landingPath("")}</span><input id="lp-slug" name="slug" maxLength={LP_LIMITS.slugMax} pattern="[a-z0-9]+(-[a-z0-9]+)*" className="input" placeholder="made from the name" /></div>
          </div>
          <button className="btn-primary">Create page</button>
          <p className="text-xs text-ink-soft sm:col-span-3">It starts unpublished with a banner and a products section, so you can set it up first.</p>
        </ActionForm>
      </section>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <caption className="sr-only">Landing pages</caption>
          <thead className="border-b border-line text-left text-xs uppercase">
            <tr><th scope="col" className="px-4 py-3">Page</th><th scope="col">Status</th><th scope="col" className="text-right">Sections</th><th scope="col" className="px-4">Updated</th><th scope="col" className="row-actions px-4">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {pages.map((p) => {
              const st = PAGE_STATE[sectionState(p, now)];
              return (
                <tr key={p.id} className="hover:bg-leaf-50">
                  <td className="px-4 py-3">
                    <Link href={`/admin/landing-pages/${p.id}`} className="font-semibold text-leaf-700 hover:underline">{p.title}</Link>
                    <span className="block text-xs text-ink-faint">{landingPath(p.slug)}{p.noIndex ? " · hidden from Google" : ""}</span>
                  </td>
                  <td>
                    <span className={`pill ${st.cls}`}>{st.label}</span>
                    {(p.startsAt || p.endsAt) && <span className="block text-xs text-ink-faint">{p.startsAt ? `from ${istDateTime(p.startsAt)}` : ""}{p.endsAt ? ` until ${istDateTime(p.endsAt)}` : ""}</span>}
                  </td>
                  <td className="tnum text-right">{p._count.sections}</td>
                  <td className="px-4">{istDateTime(p.updatedAt)}</td>
                  <td className="row-actions px-4"><RowActions label={p.title} edit={`/admin/landing-pages/${p.id}`} toggle={{ action: switchLandingPage, id: p.id, on: p.isActive, offLabel: "Unpublish", onLabel: "Publish", confirm: `Unpublish “${p.title}”? Its link stops working for customers.` }} del={{ action: deleteLandingPage, id: p.id, confirm: `Delete the landing page “${p.title}”? Its link stops working. This can't be undone.` }}><a href={landingPath(p.slug)} target="_blank" rel="noreferrer" className="btn-ghost h-8 whitespace-nowrap !px-3 text-xs">View ↗</a></RowActions></td>
                </tr>
              );
            })}
            {pages.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-ink-soft">No landing pages yet. Create one above.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
