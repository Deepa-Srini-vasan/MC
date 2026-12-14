"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useCart } from "./cart";
import { CartContents } from "./CartContents";
import { useT } from "@/i18n/client";

/** Slide-out cart; the same contents as the full cart page (/cart). */
export function CartDrawer() {
  const { open, setOpen, lines } = useCart();
  const t = useT();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={() => setOpen(false)}>
      <aside
        role="dialog"
        aria-label={t("cart.title")}
        className="flex h-full w-full max-w-md flex-col bg-white"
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
