/**
 * Space to leave after the home hero for the lower part of the princess strip's golden bar, which hangs
 * below the valley picture (see HeroScroll). The strip is 1991×606 and the part below the bar's middle
 * is 104px of that, i.e. 5.22% of its width; its width is the screen minus the side margins, at least 560px. Kept out of HeroScroll because that
 * file is a client component and the home page (a server component) can't read plain values from it.
 */
export const FRONT_OVERHANG = "h-[max(calc((100vw-2rem)*0.0522),30px)]";
