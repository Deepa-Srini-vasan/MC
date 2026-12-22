import Link from "next/link";
import type { HomeSection } from "@prisma/client";
import { SECTION_INFO, SECTION_TYPES, isSectionType, istDateTime, parseSection, sectionState, PRODUCT_SOURCES, type HomeSectionOf } from "@/lib/content/homeSections";
import { ActionForm } from "../products/ActionForm";
import { Icon } from "../icons";
import { addSection, deleteSection, duplicateSection, moveSection, toggleSection } from "../../homeActions";

/** The list of blocks on the home page (pageId null) or on a landing page, with the "Add a section" form. */

const STATE = {
  live: { label: "Live", cls: "bg-leaf-100 text-leaf-800" },
  off: { label: "Off", cls: "bg-line text-ink-soft" },
  scheduled: { label: "Scheduled", cls: "bg-sky-100 text-ink" },
  ended: { label: "Ended", cls: "bg-red-50 text-red-800" },
};

const CLAY: Record<string, string> = {
  BANNER: "bg-[#f6b93b] text-white", PRODUCTS: "bg-leaf-600 text-white", CATEGORIES: "bg-[#5aa9e6] text-white", FLASH_SALE: "bg-[#e0567f] text-white",
  TESTIMONIALS: "bg-[#f2a13a] text-white", RECIPES: "bg-[#8a6bd1] text-white", NEWSLETTER: "bg-[#2fb88a] text-white", TEXT: "bg-[#7d8a70] text-white",
  NEEDS: "bg-[#ef8354] text-white", REELS: "bg-[#c13584] text-white",
};

/** One line saying what the section shows. */
function summary(s: HomeSectionOf) {
  switch (s.type) {
    case "BANNER": return `${s.config.layout === "cover" ? "Picture behind text" : s.config.layout === "split" ? "Picture beside text" : s.config.layout === "half" ? "Half-width banner" : "Full-width banner"}: ${s.config.headline || "(no headline)"}`;
    case "PRODUCTS": return `${PRODUCT_SOURCES[s.config.source]}, up to ${s.config.limit}, ${s.config.layout === "grid" ? "grid" : "sideways scroller"}`;
    case "CATEGORIES": return s.config.categoryIds.length ? `${s.config.categoryIds.length} chosen categories` : "All categories";
    case "FLASH_SALE": return s.config.offerId ? "Countdown offer and its products" : "No offer chosen yet";
    case "TESTIMONIALS": return s.config.source === "manual" ? `${s.config.quotes.length} typed quotes` : `Latest 4★+ reviews (up to ${s.config.limit})`;
    case "RECIPES": return `Latest ${s.config.limit} ${s.config.kind === "ALL" ? "recipes & articles" : s.config.kind === "RECIPE" ? "recipes" : "articles"}`;
    case "NEWSLETTER": return s.config.heading || "Join the Club";
    case "NEEDS": return `${s.config.tiles.length} tiles: ${s.config.tiles.map((x) => x.label).join(", ")}`;
    case "REELS": return `${s.config.reels.length} Instagram reel${s.config.reels.length === 1 ? "" : "s"}`;
    case "TEXT": return `${s.config.style === "card" ? "Storybook card" : s.config.style === "band" ? "Green band" : s.config.style === "princess" ? "Princess banner" : "Plain text"}: ${s.config.heading || "(no heading)"}`;
  }
}

export function SectionList({ rows, pageId = null, now = new Date() }: { rows: HomeSection[]; pageId?: string | null; now?: Date }) {
  return (
    <>
      <ol className="grid gap-3">
        {rows.map((r, i) => {
          const s = parseSection(r);
          const st = STATE[sectionState(r, now)];
          const type = isSectionType(r.type) ? r.type : null;
          const name = r.title || (type ? SECTION_INFO[type].label : r.type);
          return (
            <li key={r.id} className="card flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap sm:p-4">
              <div className="flex flex-col gap-1">
                <ActionForm action={moveSection}>
                  <input type="hidden" name="id" value={r.id} /><input type="hidden" name="dir" value="up" />
                  <button className="grid h-8 w-8 place-items-center rounded-full bg-white ring-1 ring-line hover:ring-leaf-200 disabled:opacity-30" disabled={i === 0} aria-label={`Move ${name} up`}>
                    <span aria-hidden>↑</span>
                  </button>
                </ActionForm>
                <ActionForm action={moveSection}>
                  <input type="hidden" name="id" value={r.id} /><input type="hidden" name="dir" value="down" />
                  <button className="grid h-8 w-8 place-items-center rounded-full bg-white ring-1 ring-line hover:ring-leaf-200 disabled:opacity-30" disabled={i === rows.length - 1} aria-label={`Move ${name} down`}>
                    <span aria-hidden>↓</span>
                  </button>
                </ActionForm>
              </div>
              <span className={`clay h-11 w-11 shrink-0 ${type ? CLAY[type] : "bg-line"}`} aria-hidden>
                <Icon name={type ? SECTION_INFO[type].icon : "help"} className="h-5 w-5" />
              </span>
              <div className="grid min-w-0 flex-1 gap-0.5">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="tnum text-xs font-bold text-ink-faint">{i + 1}.</span>
                  <Link href={`/admin/home-page/${r.id}`} className="font-bold hover:text-leaf-700">{name}</Link>
                  <span className={`pill ${st.cls}`}>{st.label}</span>
                  <span className="pill bg-grain-50 text-grain-700">{type ? SECTION_INFO[type].label : r.type}</span>
                </p>
                <p className="truncate text-sm text-ink-soft">{s ? summary(s) : <span className="text-red-700">Settings need fixing: open it to correct them.</span>}</p>
                {(r.startsAt || r.endsAt) && (
                  <p className="text-xs text-ink-soft"><Icon name="clock" className="mr-1 inline h-3.5 w-3.5" />{r.startsAt ? `from ${istDateTime(r.startsAt)}` : "now"} {r.endsAt ? `until ${istDateTime(r.endsAt)}` : "with no end"}</p>
                )}
              </div>
              <div className="flex flex-wrap items-start gap-2">
                <Link href={`/admin/home-page/${r.id}`} className="btn-ghost px-4 py-2">Edit</Link>
                <ActionForm action={toggleSection}>
                  <input type="hidden" name="id" value={r.id} />
                  <button className="btn-ghost px-4 py-2" aria-label={`${r.isActive ? "Turn off" : "Turn on"} ${name}`}>{r.isActive ? "Turn off" : "Turn on"}</button>
                </ActionForm>
                <ActionForm action={duplicateSection}>
                  <input type="hidden" name="id" value={r.id} />
                  <button className="btn-ghost px-4 py-2" aria-label={`Duplicate ${name}`}>Duplicate</button>
                </ActionForm>
                <ActionForm action={deleteSection} confirm={`Delete the section “${name}”? This can't be undone.`} className="max-w-xs">
                  <input type="hidden" name="id" value={r.id} />
                  <button className="btn-ghost px-4 py-2 text-red-700" aria-label={`Delete ${name}`}>Delete</button>
                </ActionForm>
              </div>
            </li>
          );
        })}
      </ol>

      <section className="card grid gap-3 p-5" aria-labelledby="add-h">
        <h2 id="add-h" className="font-bold">Add a section</h2>
        <p className="-mt-2 text-sm text-ink-soft">{pageId ? "New sections go at the bottom of this page." : "New sections start switched off at the bottom of the page, so you can set them up before customers see them."}</p>
        <ActionForm action={addSection} className="grid gap-3">
          {pageId && <input type="hidden" name="pageId" value={pageId} />}
          <div className="grid gap-2 sm:grid-cols-2">
            {SECTION_TYPES.map((t, i) => (
              <label key={t} className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-white p-3 text-sm has-[:checked]:border-leaf-600 has-[:checked]:bg-leaf-50">
                <input type="radio" name="type" value={t} defaultChecked={i === 0} className="mt-1 accent-leaf-700" />
                <span className={`clay h-8 w-8 shrink-0 ${CLAY[t]}`} aria-hidden><Icon name={SECTION_INFO[t].icon} className="h-4 w-4" /></span>
                <span><b>{SECTION_INFO[t].label}</b><span className="block text-xs text-ink-soft">{SECTION_INFO[t].hint}</span></span>
              </label>
            ))}
          </div>
          <div><button className="btn-primary">Add section</button></div>
        </ActionForm>
      </section>
    </>
  );
}
