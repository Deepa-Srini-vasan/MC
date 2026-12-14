"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useT } from "@/i18n/client";
import { splitLocale } from "@/i18n/config";

const ITEMS = [
  { href: "/b2b", key: "order" },
  { href: "/b2b/orders", key: "orders" },
  { href: "/b2b/quotes", key: "quotes" },
  { href: "/b2b/team", key: "team" },
] as const;

export function B2BNav() {
  const t = useT();
  const path = splitLocale(usePathname()).path;
  return (
    <nav className="flex max-w-full gap-1 overflow-x-auto rounded-lg bg-leaf-50 p-1 text-sm">
      {ITEMS.map((i) => {
        const active = i.href === "/b2b" ? path === "/b2b" : path.startsWith(i.href);
        return <Link key={i.href} href={i.href} className={`shrink-0 rounded-md px-3 py-1.5 ${active ? "bg-white font-semibold shadow-sm" : "text-ink-soft hover:text-ink"}`}>{t(`b2b.nav.${i.key}`)}</Link>;
      })}
    </nav>
  );
}
