"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useT } from "@/i18n/client";
import { formatDate } from "@/i18n/format";
import promoEn from "@/i18n/en/promo";

const two = (n: number) => String(n).padStart(2, "0");

function parts(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

/**
 * Live countdown to a flash sale's end. Ticks each second; screen readers get the end date once
 * (the ticking digits are aria-live="off" so they aren't read out every second). At zero it stops
 * and refreshes the page, so sections and ribbons for the ended offer disappear.
 *
 * The server renders a same-width placeholder, so nothing shifts when the digits appear.
 */
export function Countdown({ endsAt, variant = "chip", className = "" }: { endsAt: string; variant?: "chip" | "inline" | "big"; className?: string }) {
  const end = new Date(endsAt).getTime();
  const [left, setLeft] = useState<number | null>(null);
  const router = useRouter();
  const refreshed = useRef(false);
  // Also rendered by the admin home-page preview, which has no language context: fall back to English there.
  const t = useT();
  const locale = useLocale();
  const tr = (k: keyof typeof promoEn.countdown, vars?: Record<string, string | number>) => t.dyn(`promo.countdown.${k}`, vars, promoEn.countdown[k]);

  useEffect(() => {
    const tick = () => {
      const ms = end - Date.now();
      setLeft(Math.max(0, ms));
      if (ms <= 0) {
        clearInterval(t);
        if (!refreshed.current) {
          refreshed.current = true;
          router.refresh();
        }
      }
    };
    const t = setInterval(tick, 1000);
    tick();
    return () => clearInterval(t);
  }, [end, router]);

  const endText = formatDate(endsAt, locale, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
  const p = left == null ? null : parts(left);
  const over = left === 0;

  if (variant === "big") {
    const cells: [string, string][] = [
      [p ? two(p.d) : "--", tr("days")],
      [p ? two(p.h) : "--", tr("hours")],
      [p ? two(p.m) : "--", tr("min")],
      [p ? two(p.s) : "--", tr("sec")],
    ];
    return (
      <div className={className}>
        <p className="sr-only" suppressHydrationWarning>{tr("endsOn", { date: endText })}</p>
        <div role="timer" aria-live="off" className="flex gap-2 sm:gap-3">
          {cells.map(([v, l]) => (
            <span key={l} className="grid min-w-[3.6rem] justify-items-center rounded-2xl border-2 border-white/70 bg-white/90 px-2 py-2 text-ink shadow-[0_4px_0_rgba(42,33,72,.18)] sm:min-w-[4.4rem]">
              <span className="tnum font-display text-2xl font-bold leading-none sm:text-3xl">{v}</span>
              <span className="mt-1 text-[11px] font-bold uppercase tracking-wider text-ink-soft">{l}</span>
            </span>
          ))}
        </div>
        {over && <p className="mt-2 text-sm font-bold">{tr("saleEnded")}</p>}
      </div>
    );
  }

  const clock = p ? `${p.d ? `${tr("dayShort", { d: p.d })} ` : ""}${two(p.h)}:${two(p.m)}:${two(p.s)}` : "--:--:--";
  const label = over ? tr("ended") : tr("endsIn", { clock });
  if (variant === "inline") {
    return (
      <p className={`flex flex-wrap items-center gap-2 text-sm font-bold text-[#c2502b] ${className}`}>
        <span aria-hidden>⏱</span>
        <span role="timer" aria-live="off" className="tnum">{label}</span>
        <span className="sr-only" suppressHydrationWarning>{tr("endsOn", { date: endText })}</span>
      </p>
    );
  }
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-candy-100 px-2 py-0.5 text-[11px] font-extrabold text-[#b23a6a] ${className}`}>
      <span aria-hidden>⏱</span>
      <span role="timer" aria-live="off" className="tnum">{label}</span>
      <span className="sr-only" suppressHydrationWarning>{tr("endsOn", { date: endText })}</span>
    </span>
  );
}
