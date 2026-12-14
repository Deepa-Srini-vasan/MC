"use client";

import { Children, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useT } from "@/i18n/client";

/**
 * Swipeable row of banners (native scroll-snap, so touch swiping just works) with dots.
 * Autoplay is off unless the first banner asks for it, never runs with reduced motion,
 * pauses on hover/focus and has a pause button.
 */
export function BannerCarousel({ children, widths, autoplay = false, label }: { children: ReactNode; widths: ("full" | "half")[]; autoplay?: boolean; label?: string }) {
  const t = useT();
  const slides = Children.toArray(children);
  const track = useRef<HTMLUListElement>(null);
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [reduced, setReduced] = useState(true);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const on = () => setReduced(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  const go = useCallback((i: number) => {
    const el = track.current;
    const li = el?.children[i] as HTMLElement | undefined;
    if (!el || !li) return;
    el.scrollTo({ left: li.offsetLeft - (el.children[0] as HTMLElement).offsetLeft, behavior: reduced ? "auto" : "smooth" });
  }, [reduced]);

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const kids = Array.from(el.children) as HTMLElement[];
        const x = el.scrollLeft;
        let best = 0;
        kids.forEach((k, i) => {
          const pos = (n: HTMLElement) => Math.abs(n.offsetLeft - kids[0].offsetLeft - x);
          if (pos(k) < pos(kids[best])) best = i;
        });
        // At the end of the row the last slides may never reach the left edge.
        if (x + el.clientWidth >= el.scrollWidth - 4) best = kids.length - 1;
        setActive(best);
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);

  const running = autoplay && !reduced && !paused && !userPaused && slides.length > 1;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => go((active + 1) % slides.length), 6000);
    return () => clearInterval(t);
  }, [running, active, slides.length, go]);

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label={label ?? t("home.sections.featured")}
      className="grid gap-4"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <ul ref={track} className="no-scrollbar relative -mx-4 flex snap-x snap-mandatory gap-6 overflow-x-auto scroll-px-4 px-4 sm:mx-0 sm:scroll-px-0 sm:px-0" aria-live={running ? "off" : "polite"}>
        {slides.map((s, i) => (
          <li
            key={i}
            role="group"
            aria-roledescription="slide"
            aria-label={t("home.carousel.slide", { n: i + 1, total: slides.length })}
            className={`shrink-0 snap-start ${widths[i] === "half" ? "w-[88%] md:w-[calc(50%-0.75rem)]" : "w-[92%] sm:w-full"}`}
          >
            {s}
          </li>
        ))}
      </ul>
      {slides.length > 1 && (
        <div className="flex items-center justify-center gap-2">
          {autoplay && !reduced && (
            <button type="button" onClick={() => setUserPaused((p) => !p)} className="mr-1 grid h-8 w-8 place-items-center rounded-full bg-white text-ink ring-1 ring-grain-300 hover:ring-grain-500" aria-label={userPaused ? t("home.carousel.play") : t("home.carousel.pause")}>
              <span aria-hidden className="text-xs">{userPaused ? "▶" : "❚❚"}</span>
            </button>
          )}
          {slides.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => go(i)}
              aria-label={t("home.carousel.show", { n: i + 1, total: slides.length })}
              aria-current={active === i ? "true" : undefined}
              className="grid h-8 w-8 place-items-center"
            >
              <span aria-hidden className={`block h-2.5 rounded-full transition-all ${active === i ? "w-6 bg-leaf-700" : "w-2.5 bg-grain-300"}`} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
