"use client";

import Link from "next/link";
import { SearchSuggest } from "./SearchSuggest";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useCart } from "./cart";
import { useT } from "@/i18n/client";
import { LanguageSwitcher } from "./i18n/LanguageSwitcher";
import { categoryIcon, UI_ICONS } from "@/lib/catalog/categoryIcons";
import { BUILD_A_BOX } from "@/lib/core/features";

const ICON = "relative grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink transition-colors hover:bg-leaf-50 hover:text-leaf-800";

/** Cart: a plain bag icon with a small gold count. */
export function CartButton() {
  const { count, setOpen, ready } = useCart();
  const t = useT();
  const n = ready ? count : 0;
  return (
    <button onClick={() => setOpen(true)} className={ICON} aria-label={t("header.openCart", { count: n })}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={UI_ICONS.cart} alt="" className="h-7 w-7" />
      {n > 0 && <span className="tnum absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-grain-500 px-1 text-[10.5px] font-extrabold text-ink">{n}</span>}
    </button>
  );
}

/** Search icon that opens a slim search row under the header (Escape or × closes it). */
export function SearchToggle() {
  const [open, setOpen] = useState(false);
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <>
      <button type="button" onClick={() => setOpen((o) => !o)} className={ICON} aria-expanded={open} aria-controls="header-search" aria-label={open ? t("header.closeSearch") : t("common.search")}>
        {open ? (
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={UI_ICONS.search} alt="" className="h-[26px] w-[26px]" />
        )}
      </button>
      {open && (
        <div id="header-search" className="absolute inset-x-0 top-full border-b border-line/60 bg-paper/95 backdrop-blur-md">
          <form action="/search" className="wrap py-3" onSubmit={() => setOpen(false)}>
            <label htmlFor="q" className="sr-only">{t("common.searchProducts")}</label>
            <SearchSuggest inputRef={inputRef} id="q" className="input !rounded-full bg-white" placeholder={t("header.searchPlaceholder")} onDone={() => setOpen(false)} />
          </form>
        </div>
      )}
    </>
  );
}

export function MobileMenu({ categories, account }: { categories: { slug: string; name: string }[]; account?: { href: string; label: string } }) {
  const [open, setOpen] = useState(false);
  const t = useT();
  // While open: Escape closes it and the page behind doesn't scroll.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div className="md:hidden">
      <button onClick={() => setOpen(true)} className="-ml-2 grid h-10 w-10 place-items-center rounded-full hover:bg-leaf-50" aria-label={t("header.menu.open")}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden>
          <path d="M4 8h16M4 16h10" />
        </svg>
      </button>
      {/* Drawn in <body>: the sticky header's backdrop blur would otherwise shrink a `fixed` drawer to the header's height. */}
      {open && createPortal(
        <div className="fixed inset-0 z-50 bg-black/40" onClick={() => setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label={t("header.menu.title")} className="h-full w-80 max-w-[85vw] overflow-y-auto bg-paper p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <span className="font-display text-xl font-semibold">{t("header.menu.title")}</span>
              <button onClick={() => setOpen(false)} className="rounded p-1 text-2xl leading-none" aria-label={t("header.menu.close")}>×</button>
            </div>
            <form action="/search" className="mb-4">
              <label htmlFor="mq" className="sr-only">{t("common.search")}</label>
              <SearchSuggest id="mq" className="input" placeholder={t("common.searchProducts")} onDone={() => setOpen(false)} />
            </form>
            <ul className="grid">
              {categories.map((c) => (
                <li key={c.slug}>
                  <Link href={`/c/${c.slug}`} onClick={() => setOpen(false)} className="flex items-center gap-3 border-b border-line px-1 py-2 font-medium hover:text-leaf-700">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {categoryIcon(c.slug) ? <img src={categoryIcon(c.slug)!} alt="" className="h-9 w-11 shrink-0 rounded-lg bg-[#fdf6e9] object-contain" /> : null}
                    {c.name}
                  </Link>
                </li>
              ))}
              <li><Link href="/c/all?combo=1" onClick={() => setOpen(false)} className="flex items-center gap-3 border-b border-line px-1 py-2 font-medium text-grain-700">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={categoryIcon("combos")!} alt="" className="h-9 w-11 shrink-0 rounded-lg bg-[#fdf6e9] object-contain" />{t("header.combosShort")}</Link></li>
              <li><Link href="/c/all?offer=1" onClick={() => setOpen(false)} className="flex items-center gap-3 border-b border-line px-1 py-2 font-medium text-[#b3261e]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={categoryIcon("offers")!} alt="" className="h-9 w-11 shrink-0 rounded-lg bg-[#fdf6e9] object-contain" />{t("header.offers")}</Link></li>
              {BUILD_A_BOX && <li><Link href="/boxes" onClick={() => setOpen(false)} className="block border-b border-line px-1 py-3 font-medium hover:text-leaf-700">{t("header.buildBox")}</Link></li>}
              <li><Link href="/recipes" onClick={() => setOpen(false)} className="flex items-center gap-3 border-b border-line px-1 py-2 font-medium hover:text-leaf-700">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={categoryIcon("recipes")!} alt="" className="h-9 w-11 shrink-0 rounded-lg bg-[#fdf6e9] object-contain" />{t("header.recipesStories")}</Link></li>
              {[
                { href: "/play", icon: "game", label: t("header.game") },
                { href: "/story", icon: "story", label: t("header.storyBook") },
              ].map((l) => (
                <li key={l.icon}><Link href={l.href} onClick={() => setOpen(false)} className="flex items-center gap-3 border-b border-line px-1 py-2 font-medium hover:text-leaf-700">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={categoryIcon(l.icon)!} alt="" className="h-9 w-11 shrink-0 rounded-lg bg-[#fdf6e9] object-contain" />{l.label}</Link></li>
              ))}
              {account && <li><Link href={account.href} onClick={() => setOpen(false)} className="block border-b border-line px-1 py-3 font-medium hover:text-leaf-700">{account.label}</Link></li>}
              <li><Link href="/track" onClick={() => setOpen(false)} className="flex items-center gap-3 border-b border-line px-1 py-2 font-medium hover:text-leaf-700">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={UI_ICONS.box} alt="" className="h-9 w-11 shrink-0 object-contain p-1" />{t("header.trackOrder")}</Link></li>
              <li><Link href="/gift-cards" onClick={() => setOpen(false)} className="block border-b border-line px-1 py-3 font-medium hover:text-leaf-700">{t("header.giftCards")}</Link></li>
              <li><Link href="/business" onClick={() => setOpen(false)} className="block px-1 py-3 font-semibold text-leaf-700">{t("header.forBusiness")}</Link></li>
            </ul>
            <div className="mt-5 grid gap-2 border-t border-line pt-4">
              <span className="px-1 text-sm font-bold text-ink-soft">{t("common.lang.label")}</span>
              <LanguageSwitcher variant="list" />
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
