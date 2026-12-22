"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";

export type AccountMenuItem = { href: string; label: string; note: string; icon: ReactNode; group?: boolean };

/** Path without a language prefix (/ta/account/wishlist → /account/wishlist) and without a trailing slash. */
function plainPath(p: string) {
  const i = p.indexOf("/account");
  return (i >= 0 ? p.slice(i) : p).replace(/\/$/, "") || "/";
}

/**
 * My account side menu. It sits in the account layout, so it stays put while the right-hand side changes:
 * every section opens inside the same account screen. On phones it becomes a row of tabs you can swipe.
 */
export function AccountSidebar({ profile, greeting, menu, extra, navLabel }: {
  profile: ReactNode;
  greeting: string;
  menu: AccountMenuItem[];
  extra: ReactNode;
  navLabel: string;
}) {
  const path = plainPath(usePathname() ?? "/account");
  const onOverview = path === "/account";
  const strip = useRef<HTMLUListElement>(null);
  // Phones: bring the open section's tab into view in the swipeable row.
  useEffect(() => {
    const ul = strip.current;
    const on = ul?.querySelector<HTMLElement>('[aria-current="page"]');
    if (ul && on && ul.scrollWidth > ul.clientWidth) ul.scrollTo({ left: on.parentElement!.offsetLeft - 8 });
  }, [path]);
  const isActive = (href: string) => (href === "/account" ? onOverview : path.startsWith(href));
  return (
    <aside className="grid min-w-0 grid-cols-1 gap-4 lg:sticky lg:top-28">
      {/* Profile card on desktop; on phones the overview's welcome banner does this job. */}
      <section className="acct-panel relative hidden gap-3 overflow-hidden lg:grid">
        {profile}
        <p className="break-words text-xl font-bold">{greeting}</p>
      </section>

      <nav aria-label={navLabel} className="acct-panel sticky top-16 z-20 !p-2 lg:static">
        <ul ref={strip} className="relative -mx-1 flex snap-x gap-1 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] lg:mx-0 lg:grid lg:overflow-visible lg:px-0 lg:pb-0">
          {menu.map((m) => {
            const active = isActive(m.href);
            return (
              <li key={m.href} className={`shrink-0 snap-start lg:min-w-0 ${m.group ? "lg:mt-1.5 lg:border-t lg:border-line lg:pt-1.5" : ""}`}>
                <Link
                  href={m.href}
                  aria-current={active ? "page" : undefined}
                  className={`group flex items-center gap-2.5 whitespace-nowrap rounded-2xl px-3 py-2 text-sm font-semibold transition lg:gap-3 lg:whitespace-normal ${active ? "bg-leaf-700 text-white shadow-sm" : "hover:bg-leaf-50"}`}
                >
                  <span aria-hidden className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl empty:invisible lg:h-9 lg:w-9 ${active ? "bg-white/90" : "bg-[#fdf6e9]"}`}>{m.icon}</span>
                  <span className="min-w-0 flex-1 leading-tight">{m.label}</span>
                  {m.note && <span className={`tnum hidden rounded-full px-2 py-0.5 text-xs font-bold lg:inline ${active ? "bg-white/20 text-white" : "bg-leaf-100 text-leaf-800"}`}>{m.note}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
        <div className="hidden lg:block">{extra}</div>
      </nav>
    </aside>
  );
}
