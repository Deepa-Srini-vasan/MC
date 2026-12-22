import { cache } from "react";
import { db } from "@/lib/core/db";
import { sectionState, type HomeSectionOf } from "@/lib/content/homeSections";

export * from "@/lib/marketing/landingPageRules";

/** A landing page by its address (once per request: metadata and page share it). */
export const landingPageBySlug = cache((slug: string) => db.landingPage.findUnique({ where: { slug } }));

/** Live = published and inside its dates. */
export const isPageLive = (p: { isActive: boolean; startsAt: Date | null; endsAt: Date | null }, now = new Date()) => sectionState(p, now) === "live";

/** Words for the search description and the picture for shared links, from the page's first banner / text. */
export function pageSummary(sections: HomeSectionOf[]) {
  let text = "";
  let image: string | null = null;
  for (const s of sections) {
    if (s.type === "BANNER") {
      text ||= [s.config.headline, s.config.subtext].filter(Boolean).join(". ");
      image ||= s.config.imageUrl || null;
    } else if (s.type === "TEXT") {
      text ||= [s.config.heading, s.config.body].filter(Boolean).join(". ");
      image ||= s.config.imageUrl || null;
    }
  }
  return { text, image };
}
