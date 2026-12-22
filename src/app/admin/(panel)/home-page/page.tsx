import { db } from "@/lib/core/db";
import { sectionState } from "@/lib/content/homeSections";
import { pageGuard } from "../guard";
import { Icon } from "../icons";
import { SectionList } from "./SectionList";

export const metadata = { title: "Home page builder" };

export default async function HomePageBuilder({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  await pageGuard("settings");
  const { deleted } = await searchParams;
  const now = new Date();
  const rows = await db.homeSection.findMany({ where: { pageId: null }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  const liveCount = rows.filter((r) => sectionState(r, now) === "live").length;

  return (
    <div className="grid max-w-4xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Home page builder</h1>
          <p className="mt-1 text-sm text-ink-soft">
            Everything below the big princess picture at the top of the home page. Reorder, switch on and off, or schedule sections; changes show as soon as you save.
          </p>
        </div>
        <a href="/?previewSections=1" target="_blank" rel="noopener" className="btn-ghost">
          <Icon name="external" className="h-4 w-4" /> Preview home page
        </a>
      </div>
      {deleted && <p role="status" className="text-sm text-leaf-700">Section deleted.</p>}
      <p className="text-xs text-ink-soft">
        {rows.length} section{rows.length === 1 ? "" : "s"}, {liveCount} showing now. The preview also shows sections that are off or scheduled, outlined, and only to staff.
        {rows.length === 0 && " With no sections at all, the home page shows its original built-in layout."}
      </p>

      <SectionList rows={rows} now={now} />
    </div>
  );
}
