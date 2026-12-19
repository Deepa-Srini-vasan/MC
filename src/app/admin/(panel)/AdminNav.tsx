"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "./icons";
import { Art3D, NAV_ART } from "./dashIcons";

export type NavItem = { href: string; label: string; icon: string };
export type NavGroup = { title: string; items: NavItem[] };

function isActive(path: string, href: string) {
  return href === "/admin" ? path === "/admin" : path === href || path.startsWith(href + "/");
}

const OPEN_KEY = "nf-admin-nav-open";
const MINI_KEY = "nf-admin-nav-mini";

function Links({ groups, onNavigate, mini = false }: { groups: NavGroup[]; onNavigate?: () => void; mini?: boolean }) {
  const path = usePathname();
  // Drop-down groups: the group holding the current page is always open; others remember their state.
  const [openGroups, setOpenGroups] = useState<string[]>([]);
  useEffect(() => {
    try { setOpenGroups(JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]")); } catch { /* ignore */ }
  }, []);
  // The admin tour opens every group while it runs, so it can point at any menu item.
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    const on = (e: Event) => setShowAll(Boolean((e as CustomEvent<boolean>).detail));
    document.addEventListener("admin-nav-show-all", on);
    return () => document.removeEventListener("admin-nav-show-all", on);
  }, []);
  const toggle = (title: string) =>
    setOpenGroups((prev) => {
      const next = prev.includes(title) ? prev.filter((t) => t !== title) : [...prev, title];
      try { localStorage.setItem(OPEN_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });

  return (
    <nav aria-label="Admin" className={`grid gap-1 pb-4 ${mini ? "px-2" : "px-3"}`}>
      {groups.map((g) => {
        const hasActive = g.items.some((i) => isActive(path, i.href));
        const open = mini || showAll || !g.title || hasActive || openGroups.includes(g.title);
        const id = `nav-${g.title.toLowerCase().replace(/[^a-z]+/g, "-")}`;
        return (
          <div key={g.title} className="grid gap-0.5">
            {g.title && !mini && (
              <button
                type="button"
                onClick={() => toggle(g.title)}
                aria-expanded={open}
                aria-controls={id}
                disabled={hasActive}
                className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-left text-[11px] font-extrabold uppercase tracking-[.16em] text-[#b8dca3] hover:bg-white/5 disabled:cursor-default disabled:hover:bg-transparent"
              >
                <span className="flex-1">{g.title}</span>
                <Icon name="chevron" className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-90" : ""}`} />
              </button>
            )}
            {g.title && mini && <span className="mx-3 my-1 h-px bg-white/15" aria-hidden />}
            {/* Closed groups stay in the page (hidden) so the tour can still find their items. */}
            {(
              <div id={id} hidden={!open} className={`gap-0.5 ${open ? "grid" : "hidden"}`}>
                {g.items.map((i) => {
                  const active = isActive(path, i.href);
                  return (
                    <Link
                      key={i.href}
                      href={i.href}
                      onClick={onNavigate}
                      data-tour={`nav:${i.href}`}
                      aria-current={active ? "page" : undefined}
                      title={mini ? i.label : undefined}
                      aria-label={mini ? i.label : undefined}
                      className={`flex items-center rounded-xl py-2 text-[14px] font-bold transition ${mini ? "justify-center px-0" : "gap-3 px-3"} ${
                        active ? "admin-active text-[#173d0e]" : "text-white/90 hover:bg-white/10 hover:text-white"
                      }`}
                    >
                      {NAV_ART[i.href] ? <Art3D name={NAV_ART[i.href]} className="-my-1 h-[26px] w-[26px]" /> : <Icon name={i.icon} className={`h-[19px] w-[19px] shrink-0 ${active ? "text-[#173d0e]" : "text-white/85"}`} />}
                      {!mini && <span className="truncate">{i.label}</span>}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

/** Lavender sidebar on large screens; a slide-in drawer opened from the top bar on phones and tablets. */
export function AdminSidebar({ groups, brand, footer }: { groups: NavGroup[]; brand: React.ReactNode; footer: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [mini, setMini] = useState(false);
  useEffect(() => { try { setMini(localStorage.getItem(MINI_KEY) === "1"); } catch { /* ignore */ } }, []);
  const toggleMini = () => setMini((m) => { try { localStorage.setItem(MINI_KEY, m ? "0" : "1"); } catch { /* ignore */ } return !m; });
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    const onOpen = () => setOpen(true);
    document.addEventListener("admin-nav-open", onOpen);
    return () => document.removeEventListener("admin-nav-open", onOpen);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <aside
        data-mini={mini || undefined}
        className={`admin-sidebar group/side sticky top-0 hidden h-screen shrink-0 flex-col overflow-y-auto no-scrollbar rounded-r-[28px] text-white transition-[width] duration-200 lg:flex ${mini ? "w-[76px]" : "w-[248px]"}`}
      >
        <div className={`flex items-center pb-4 pt-5 ${mini ? "flex-col gap-3 px-2" : "justify-between gap-2 px-5"}`}>
          {!mini && brand}
          <button
            type="button"
            onClick={toggleMini}
            aria-label={mini ? "Expand menu" : "Minimize menu"}
            title={mini ? "Expand menu" : "Minimize menu"}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
          >
            <Icon name="chevron" className={`h-4 w-4 transition-transform ${mini ? "" : "rotate-180"}`} />
          </button>
        </div>
        <Links groups={groups} mini={mini} />
        <div className={`mt-auto pb-6 ${mini ? "px-2" : "px-5"}`}>{footer}</div>
      </aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button className="absolute inset-0 bg-[#2c263c]/40 backdrop-blur-[2px]" aria-label="Close menu" onClick={() => setOpen(false)} />
          <aside className="admin-sidebar absolute inset-y-0 left-0 flex w-[min(300px,86vw)] flex-col overflow-y-auto rounded-r-[28px] text-white">
            <div className="flex items-center justify-between px-5 pb-4 pt-5">
              {brand}
              <button onClick={() => setOpen(false)} className="grid h-9 w-9 place-items-center rounded-full bg-white/15 text-white" aria-label="Close menu"><Icon name="x" /></button>
            </div>
            <Links groups={groups} onNavigate={() => setOpen(false)} />
            <div className="mt-auto px-5 pb-6">{footer}</div>
          </aside>
        </div>
      )}
    </>
  );
}
