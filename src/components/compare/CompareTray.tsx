"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useT } from "@/i18n/client";
import { splitLocale } from "@/i18n/config";
import { useCompare, compareHref } from "./compareStore";

/** Floating "Compare (2)" tray, shown on store pages once something is picked. */
export function CompareTray() {
  const { items, remove, clear } = useCompare();
  const t = useT();
  const pathname = usePathname();
  // /ta/compare and /compare are the same page.
  const path = pathname ? splitLocale(pathname).path : null;
  if (!items.length || path?.startsWith("/compare") || path?.startsWith("/checkout") || path?.startsWith("/boxes/")) return null;
  return (
    <aside aria-label={t("compare.tray.region")} className="fixed bottom-4 left-4 z-40 flex max-w-[calc(100vw-2rem)] items-center gap-2 rounded-full border-2 border-sky-400 bg-white/95 p-1.5 pl-2 shadow-[0_12px_30px_-12px_rgba(43,35,80,.5)] backdrop-blur">
      <ul className="hidden items-center gap-1 sm:flex">
        {items.map((i) => (
          <li key={i.slug} className="flex max-w-[9rem] items-center gap-1 rounded-full bg-sky-100 py-1 pl-2.5 pr-1 text-xs font-bold">
            <span className="truncate">{i.name}</span>
            <button type="button" onClick={() => remove(i.slug)} className="grid h-5 w-5 place-items-center rounded-full leading-none hover:bg-white" aria-label={t("compare.tray.remove", { name: i.name })}>×</button>
          </li>
        ))}
      </ul>
      {items.length > 1 ? (
        <Link href={compareHref(items)} className="btn-primary !px-4 !py-2">{t("compare.tray.open", { count: items.length })}</Link>
      ) : (
        <span className="px-2 text-xs font-bold text-ink-soft">{t("compare.tray.pickOne")}</span>
      )}
      <button type="button" onClick={clear} className="rounded-full px-2.5 py-2 text-xs font-bold text-ink-soft hover:bg-sky-100" aria-label={t("compare.tray.clearLabel")}>{t("compare.tray.clear")}</button>
    </aside>
  );
}
