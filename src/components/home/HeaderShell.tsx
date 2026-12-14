"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Home header frame: see-through while the hero art is behind it, then solid cream
 * once the page has scrolled past the hero (the #hero-end marker placed after it).
 * Children style themselves with group-data-[solid=true]: variants.
 */
export function HeaderShell({ children }: { children: React.ReactNode }) {
  const [solid, setSolid] = useState(false);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const check = () => {
      const end = document.getElementById("hero-end");
      // Turn solid once the hero end reaches the bottom of the header (taller when the announcement bar is on).
      const h = ref.current?.offsetHeight ?? 80;
      setSolid(end ? end.getBoundingClientRect().top < h : window.scrollY > 40);
    };
    check();
    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => {
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
    };
  }, []);
  return (
    <header
      ref={ref}
      data-solid={solid}
      className="group fixed inset-x-0 top-0 z-50 text-white transition-colors duration-300 data-[solid=true]:bg-paper/95 data-[solid=true]:text-ink data-[solid=true]:shadow-[0_6px_24px_-16px_rgba(58,39,23,.4)] data-[solid=true]:backdrop-blur"
    >
      {children}
    </header>
  );
}
