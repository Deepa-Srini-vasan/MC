"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import type { AdminAlert } from "./alerts";
import { Avatar } from "./users/StaffForms";

const TONE: Record<AdminAlert["tone"], string> = {
  peach: "bg-gradient-to-b from-[#ffb27a] to-[#f2884a] text-white",
  lilac: "bg-gradient-to-b from-[#6cc84a] to-[#2f9a17] text-white",
  mint: "bg-gradient-to-b from-[#8fdc8a] to-[#4fb560] text-white",
  butter: "bg-gradient-to-b from-[#ffd65c] to-[#f2b425] text-white",
};

type Me = { url: string | null; initials: string; name: string; role: string };

/** Closes a popover on outside click or Escape. */
function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, close]);
  return ref;
}

/**
 * bellIcon: the storefront's 3D bell picture (public/brand/icons/ui-bell.webp, client artwork) when it
 * exists, so admin and store share one bell; otherwise the plain line bell.
 */
export function TopBar({ alerts, avatar, canSearch, bellIcon }: { alerts: AdminAlert[]; avatar: Me; canSearch: boolean; bellIcon?: string | null }) {
  const [bell, setBell] = useState(false);
  const [menu, setMenu] = useState(false);
  const bellRef = useDismiss(bell, () => setBell(false));
  const menuRef = useDismiss(menu, () => setMenu(false));
  const search = useRef<HTMLInputElement>(null);
  const total = alerts.reduce((s, a) => s + a.count, 0);
  const [mac, setMac] = useState(true);

  // ⌘K / Ctrl+K focuses the search box from anywhere in the admin.
  useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.platform));
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search.current?.focus();
        search.current?.select();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const round = "grid h-12 w-12 place-items-center rounded-full bg-white text-[#173d0e] shadow-[0_10px_22px_-14px_rgba(27,90,10,.7)] ring-1 ring-[#e0ead8]";

  return (
    <header className="relative z-30 flex items-center gap-3 px-4 py-4 sm:px-8 print:hidden">
      <button type="button" onClick={() => document.dispatchEvent(new Event("admin-nav-open"))} className={`${round} shrink-0 lg:hidden`} aria-label="Open menu">
        <Icon name="menu" />
      </button>
      {canSearch ? (
        <form action="/admin/search" role="search" className="relative min-w-0 flex-1 sm:max-w-[460px]">
          <label htmlFor="admin-q" className="sr-only">Search orders, customers and products</label>
          <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#5d6f55]" />
          <input
            ref={search}
            id="admin-q"
            name="q"
            placeholder="Search orders, customers, products…"
            className="h-12 w-full rounded-full border-0 bg-white pl-12 pr-16 text-[15px] shadow-[0_10px_24px_-16px_rgba(27,90,10,.6)] ring-1 ring-[#e0ead8] placeholder:text-[#86937e] focus:outline-none focus:ring-2 focus:ring-[#a6d38c]"
          />
          <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-lg bg-[#edf6e6] px-2 py-1 font-sans text-xs font-bold text-[#5d6f55] sm:block">{mac ? "⌘" : "Ctrl"} K</kbd>
        </form>
      ) : <div className="flex-1" />}

      <div className="ml-auto flex items-center gap-3">
        <div ref={bellRef} className="relative">
          <button type="button" onClick={() => setBell((o) => !o)} aria-expanded={bell} aria-label={total ? `Alerts: ${total} waiting` : "Alerts: nothing waiting"} className={`${round} relative`}>
            {bellIcon ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={bellIcon} alt="" aria-hidden className="h-[30px] w-[30px] object-contain" />
            ) : <Icon name="bell" className="h-[22px] w-[22px]" />}
            {total > 0 && <span className="absolute right-3 top-2.5 h-2.5 w-2.5 rounded-full bg-[#ef3f4a] ring-2 ring-white" aria-hidden />}
          </button>
          {bell && (
            <div className="absolute right-0 top-[calc(100%+10px)] w-[min(340px,calc(100vw-2rem))] rounded-[22px] bg-[#fffdf9] p-3 shadow-[0_24px_50px_-20px_rgba(20,60,10,.5)] ring-1 ring-line">
              <p className="px-2 pb-2 text-sm font-extrabold text-[#173d0e]">Waiting for you {total > 0 && <span className="tnum font-bold text-ink-faint">· {total}</span>}</p>
              {alerts.length === 0 ? (
                <p className="px-2 pb-2 text-sm text-ink-soft">All caught up. Nothing needs attention right now.</p>
              ) : (
                <ul className="grid gap-1">
                  {alerts.map((a) => (
                    <li key={a.key}>
                      <Link href={a.href} onClick={() => setBell(false)} className="flex items-center gap-3 rounded-2xl p-2 hover:bg-leaf-50">
                        <span className={`clay h-9 w-9 shrink-0 ${TONE[a.tone]}`}><Icon name={a.icon} className="h-[18px] w-[18px]" /></span>
                        <span className="flex-1 text-sm font-semibold">{a.label}</span>
                        <span className="tnum rounded-full bg-leaf-50 px-2.5 py-0.5 text-sm font-extrabold text-leaf-700">{a.count}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div ref={menuRef} className="relative">
          <button type="button" onClick={() => setMenu((o) => !o)} aria-expanded={menu} aria-haspopup="menu" className="flex items-center gap-2.5 rounded-full bg-white py-1.5 pl-1.5 pr-1.5 shadow-[0_10px_22px_-14px_rgba(27,90,10,.7)] ring-1 ring-[#e0ead8] sm:pr-4">
            <Avatar url={avatar.url} initials={avatar.initials} size={40} />
            <span className="hidden text-left leading-tight sm:block">
              <span className="block max-w-[150px] truncate text-[15px] font-extrabold text-[#1f3318]">{avatar.name}</span>
              <span className="block text-xs font-semibold text-ink-faint">{avatar.role}</span>
            </span>
            <svg viewBox="0 0 24 24" className={`hidden h-4 w-4 text-[#173d0e] transition sm:block ${menu ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
            <span className="sr-only">Account menu</span>
          </button>
          {menu && (
            <div role="menu" className="absolute right-0 top-[calc(100%+10px)] w-56 rounded-[20px] bg-[#fffdf9] p-2 shadow-[0_24px_50px_-20px_rgba(20,60,10,.5)] ring-1 ring-line">
              <Link role="menuitem" href="/admin/account" onClick={() => setMenu(false)} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold hover:bg-leaf-50"><Icon name="user" className="h-4 w-4" /> My account</Link>
              <Link role="menuitem" href="/" target="_blank" onClick={() => setMenu(false)} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold hover:bg-leaf-50"><Icon name="external" className="h-4 w-4" /> View store</Link>
              <form action="/api/auth/logout" method="post">
                <button role="menuitem" className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold text-[#c0392b] hover:bg-red-50"><Icon name="logout" className="h-4 w-4" /> Log out</button>
              </form>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
