"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { useCart } from "./cart";
import { CartContents } from "./CartContents";
import { useT } from "@/i18n/client";

/** Slide-out cart; the same contents as the full cart page (/cart). */
export function CartDrawer() {
  const { open, setOpen, lines } = useCart();
  const t = useT();

  const panel = useRef<HTMLElement>(null);

  // Keyboard: move focus into the drawer when it opens, keep Tab inside it, close on Escape,
  // and hand focus back to where it was (e.g. the Add to cart button) when it closes.
  useEffect(() => {
    if (!open) return;
    const back = document.activeElement as HTMLElement | null;
    const el = panel.current;
    el?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); return; }
      if (e.key !== "Tab" || !el) return;
      const items = [...el.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea,[tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null);
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1];
      if (!el.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
      else if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); if (back?.isConnected) back.focus(); };
  }, [open, setOpen]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={() => setOpen(false)}>
      <aside
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={t("cart.title")}
        tabIndex={-1}
        className="flex h-full w-full max-w-md flex-col bg-white outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <h2 className="text-lg font-bold">{t("cart.title")}</h2>
          <div className="flex items-center gap-3">
            {lines.length > 0 && <Link href="/cart" onClick={() => setOpen(false)} className="text-sm text-leaf-700 underline">{t("cart.viewFull")}</Link>}
            <button onClick={() => setOpen(false)} className="rounded p-1 text-2xl leading-none" aria-label={t("cart.close")}>×</button>
          </div>
        </div>
        <CartContents layout="drawer" active={open} onNavigate={() => setOpen(false)} />
      </aside>
    </div>
  );
}
