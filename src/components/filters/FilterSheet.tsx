"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/client";

/**
 * Filters as a row of dropdowns on larger screens; on phones a "Filters" button opens them in a bottom
 * sheet, where each dropdown is an accordion section. The dropdowns are <details> elements, so they work
 * without JS; on larger screens this keeps one open at a time and closes them on outside click or Escape.
 */
export function FilterSheet({ activeCount, resultLabel, children }: { activeCount: number; resultLabel: string; children: React.ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const wide = () => window.matchMedia("(min-width: 768px)").matches;
    const all = () => Array.from(panel.querySelectorAll("details"));
    const closeAll = (except?: Element) => all().forEach((d) => d !== except && d.removeAttribute("open"));
    const onToggle = (e: Event) => {
      const d = e.target as HTMLDetailsElement;
      if (wide() && d.open) closeAll(d);
    };
    const onDown = (e: PointerEvent) => wide() && !panel.contains(e.target as Node) && closeAll();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !wide()) return;
      const open = all().find((d) => d.open);
      if (!open) return;
      open.removeAttribute("open");
      open.querySelector("summary")?.focus();
    };
    // Picking an option in a pick-one group closes its dropdown.
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element).closest("a");
      const d = a?.closest("details[data-single]");
      if (d && wide()) d.removeAttribute("open");
    };
    panel.addEventListener("toggle", onToggle, true);
    panel.addEventListener("click", onClick);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      panel.removeEventListener("toggle", onToggle, true);
      panel.removeEventListener("click", onClick);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const opener = openerRef.current; // the button that opened the sheet gets focus back on close
    closeRef.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const mq = window.matchMedia("(min-width: 768px)");
    const onMq = () => mq.matches && setOpen(false);
    window.addEventListener("keydown", onKey);
    mq.addEventListener("change", onMq);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
      mq.removeEventListener("change", onMq);
      opener?.focus();
    };
  }, [open]);

  return (
    <>
      <button
        ref={openerRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        aria-controls="filter-panel"
        className="btn-ghost gap-2 md:hidden"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden><path d="M4 6h16M7 12h10M10 18h4" /></svg>
        {t("catalog.grid.filters")}{activeCount > 0 && <span className="tnum grid h-5 min-w-5 place-items-center rounded-full bg-leaf-700 px-1 text-[11px] text-white">{activeCount}</span>}
      </button>
      {open && <div className="fixed inset-0 z-40 bg-black/40 md:hidden" onClick={() => setOpen(false)} aria-hidden />}
      <div
        ref={panelRef}
        id="filter-panel"
        role={open ? "dialog" : undefined}
        aria-modal={open ? true : undefined}
        aria-label={open ? t("catalog.grid.filters") : undefined}
        className={
          open
            ? "fixed inset-x-0 bottom-0 z-50 grid max-h-[85vh] grid-rows-[auto_1fr_auto] rounded-t-[32px] bg-white shadow-2xl md:static md:block md:rounded-none md:bg-transparent md:shadow-none"
            : "hidden md:block"
        }
      >
        {open && (
          <div className="flex items-center justify-between border-b border-line px-5 py-4 md:hidden">
            <span className="font-display text-lg font-bold">{t("catalog.grid.filters")}</span>
            <button ref={closeRef} type="button" onClick={() => setOpen(false)} className="rounded-full p-1 text-2xl leading-none" aria-label={t("catalog.grid.closeFilters")}>×</button>
          </div>
        )}
        <div className={open ? "overflow-y-auto px-5 py-4" : ""}>{children}</div>
        {open && (
          <div className="border-t border-line p-4 md:hidden">
            <button type="button" onClick={() => setOpen(false)} className="btn-primary w-full">{t("catalog.grid.show", { label: resultLabel })}</button>
          </div>
        )}
      </div>
    </>
  );
}
