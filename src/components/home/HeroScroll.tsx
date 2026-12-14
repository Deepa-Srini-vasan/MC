"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import Lenis from "lenis";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import "lenis/dist/lenis.css";
import { useT } from "@/i18n/client";

gsap.registerPlugin(ScrollTrigger);

/** How far (in % of its own height) the front strip ends up below the edge: its bar's middle is 82.8% down. */
const BAR_DROP = 17.2;

/**
 * Hero: the valley painting with a see-through front layer (the millet princess, a golden bar and
 * her animal friends). The hero stays pinned for a short scroll while the valley drifts in slowly and
 * the front layer, hidden below the screen at first, rises until the middle of its golden bar sits
 * on the valley's bottom edge: the princess and animals stand over the painting and the lower part of
 * the bar hangs below it (the page leaves
 * room for that with FRONT_OVERHANG from ./heroLayout after the hero). It starts hidden in CSS too, so it never
 * flashes before the script runs. With reduced motion nothing moves: it just sits on the edge.
 */
export function HeroScroll({
  day,
  front,
}: {
  day: { src: string; alt: string };
  /** Transparent picture laid over the bottom of the valley, full width. */
  front?: { src: string; alt: string; width: number; height: number };
}) {
  const root = useRef<HTMLDivElement>(null);
  const t = useT();

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const mm = gsap.matchMedia();

    mm.add("(prefers-reduced-motion: no-preference)", () => {
      // Smooth, eased wheel/trackpad scrolling; touch keeps native scrolling.
      const lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 0.9 });
      lenis.on("scroll", ScrollTrigger.update);
      const raf = (t: number) => lenis.raf(t * 1000);
      gsap.ticker.add(raf);
      gsap.ticker.lagSmoothing(0);

      const q = gsap.utils.selector(el);
      const tl = gsap.timeline({ defaults: { ease: "none" } });
      tl.to(q("[data-layer=scene]"), { scale: 1.08, yPercent: -3, duration: 1 }, 0)
        // The front layer starts just below the hero's bottom edge (off screen) and rises until the middle
        // of its golden bar sits on that edge (BAR_DROP). Explicit y: 0 stops GSAP adding the CSS offset on top.
        .fromTo(q("[data-layer=front]"), { y: 0, yPercent: 100 }, { y: 0, yPercent: BAR_DROP, duration: 1 }, 0);

      ScrollTrigger.create({
        trigger: el,
        start: "top top",
        end: () => `+=${window.innerHeight * 1.2}`,
        pin: true,
        scrub: 0.5,
        animation: tl,
        invalidateOnRefresh: true,
      });

      return () => {
        gsap.ticker.remove(raf);
        lenis.destroy();
      };
    });

    // Lantern light: on devices with a mouse, the valley is dimmed and a soft warm light follows the
    // pointer, revealing the painting in full colour where it shines. The light eases after the pointer
    // and drifts back to the middle when the pointer leaves. Touch screens keep the plain painting.
    mm.add("(prefers-reduced-motion: no-preference) and (hover: hover) and (pointer: fine)", () => {
      el.dataset.lights = "on";
      const pos = { x: 0.5, y: 0.45 };
      const to = { x: 0.5, y: 0.45 };
      const onMove = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        to.x = (e.clientX - r.left) / r.width;
        to.y = (e.clientY - r.top) / r.height;
      };
      const onLeave = () => {
        to.x = 0.5;
        to.y = 0.45;
      };
      const tick = () => {
        pos.x += (to.x - pos.x) * 0.12;
        pos.y += (to.y - pos.y) * 0.12;
        el.style.setProperty("--mx", `${(pos.x * 100).toFixed(2)}%`);
        el.style.setProperty("--my", `${(pos.y * 100).toFixed(2)}%`);
      };
      el.addEventListener("pointermove", onMove);
      el.addEventListener("pointerleave", onLeave);
      gsap.ticker.add(tick);
      return () => {
        el.removeEventListener("pointermove", onMove);
        el.removeEventListener("pointerleave", onLeave);
        gsap.ticker.remove(tick);
        delete el.dataset.lights;
      };
    });

    return () => mm.revert();
  }, []);

  return (
    // overflow-x-clip (not hidden) lets the front layer hang below the hero while still clipping it sideways;
    // z-10 keeps the overhang above the section that follows.
    <section ref={root} className="relative z-10 h-[100svh] overflow-x-clip bg-[#1f2a4a]" aria-label={t("home.hero.label")}>
      <div className="absolute inset-0 overflow-hidden">
        <div data-layer="scene" className="absolute inset-0 will-change-transform">
          <Image src={day.src} alt={day.alt} fill priority sizes="100vw" className="object-cover object-[50%_60%]" />
        </div>
        {/* Lantern light (mouse devices only; styles in globals.css): a dim veil with a hole that follows the
            pointer, plus a warm glow in the same spot. */}
        <div aria-hidden className="hero-dusk pointer-events-none absolute inset-0" />
        <div aria-hidden className="hero-glow pointer-events-none absolute inset-0" />
      </div>
      {front && (
        // A wide strip (the standing princess, golden bar, animals) with its bar on the bottom edge, with a small side
        // margin. On phones it keeps a 560px minimum, left-aligned so the princess stays in view (the animals run
        // off the right edge). unoptimized: the image resizer drops this picture's transparency.
        <div data-layer="front" className="pointer-events-none absolute bottom-0 left-2 w-[max(calc(100%-1rem),560px)] translate-y-[17.2%] will-change-transform motion-safe:translate-y-full sm:left-4 sm:w-[calc(100%-2rem)]">
          <Image src={front.src} alt={front.alt} width={front.width} height={front.height} unoptimized priority className="h-auto w-full select-none" />
        </div>
      )}
      {/* Soft shade under the floating header so its links stay readable over the bright sky. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/25 to-transparent" />
    </section>
  );
}
