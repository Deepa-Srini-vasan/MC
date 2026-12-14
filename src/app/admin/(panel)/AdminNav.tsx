"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "./icons";

export type NavItem = { href: string; label: string; icon: string };
export type NavGroup = { title: string; items: NavItem[] };

function isActive(path: string, href: string) {
  return href === "/admin" ? path === "/admin" : path === href || path.startsWith(href + "/");
}

function Links({ groups, onNavigate }: { groups: NavGroup[]; onNavigate?: () => void }) {
  const path = usePathname();
  return (
    <nav aria-label="Admin" className="grid gap-3 px-3 pb-4">
      {groups.map((g) => (
        <div key={g.title} className="grid gap-0.5">
          {g.title && (
            <p className="flex items-center gap-3 px-3 pt-1 text-[11px] font-extrabold uppercase tracking-[.16em] text-[#b8dca3]">
              {g.title}<span className="h-px flex-1 bg-white/15" aria-hidden />
            </p>
          )}
          {g.items.map((i) => {
            const active = isActive(path, i.href);
            return (
              <Link
                key={i.href}
                href={i.href}
                onClick={onNavigate}
                data-tour={`nav:${i.href}`}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 rounded-xl px-3 py-2 text-[14px] font-bold transition ${
                  active ? "admin-active text-[#173d0e]" : "text-white/90 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Icon name={i.icon} className={`h-[19px] w-[19px] shrink-0 ${active ? "text-[#173d0e]" : "text-white/85"}`} />
                <span className="truncate">{i.label}</span>
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/** Lavender sidebar on large screens; a slide-in drawer opened from the top bar on phones and tablets. */
export function AdminSidebar({ groups, brand, footer }: { groups: NavGroup[]; brand: React.ReactNode; footer: React.ReactNode }) {
  const [open, setOpen] = useState(false);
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
      <aside className="admin-sidebar sticky top-0 hidden h-screen w-[248px] shrink-0 flex-col overflow-y-auto no-scrollbar rounded-r-[28px] text-white lg:flex">
        <div className="px-5 pb-4 pt-6">{brand}</div>
        <Links groups={groups} />
        <div className="mt-auto px-5 pb-6">{footer}</div>
      </aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button className="absolute inset-0 bg-[#2c263c]/40 backdrop-blur-[2px]" aria-label="Close menu" onClick={() => setOpen(false)} />
          <aside className="admin-sidebar absolute inset-y-0 left-0 flex w-[min(300px,86vw)] flex-col overflow-y-auto rounded-r-[28px] text-white shadow-2xl">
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
