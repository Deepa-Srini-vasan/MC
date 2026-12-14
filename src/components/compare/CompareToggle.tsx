"use client";

import { useState } from "react";
import { useCompare, COMPARE_MAX } from "./compareStore";
import { useT } from "@/i18n/client";

/** A small "Compare" checkbox for product cards, quick view and the product page. */
export function CompareToggle({ slug, name, className = "" }: { slug: string; name: string; className?: string }) {
  const { has, toggle } = useCompare();
  const t = useT();
  const [msg, setMsg] = useState<string | null>(null);
  const on = has(slug);
  return (
    <span className={`relative inline-flex max-w-full ${className}`}>
      <label className={`inline-flex min-h-8 max-w-full cursor-pointer select-none items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold transition ${on ? "bg-sky-200 text-ink" : "text-ink-soft hover:bg-sky-100 hover:text-ink"}`}>
        <input
          type="checkbox"
          checked={on}
          onChange={() => {
            const ok = toggle({ slug, name });
            setMsg(ok ? null : t("compare.toggle.full", { max: COMPARE_MAX }));
            if (!ok) setTimeout(() => setMsg(null), 3500);
          }}
          className="h-3.5 w-3.5 accent-leaf-700"
          aria-label={t("compare.toggle.label", { name })}
        />
        <span aria-hidden className="min-w-0 break-words">{t("compare.toggle.compare")}</span>
      </label>
      {msg && <span role="status" className="absolute bottom-full left-0 z-10 mb-1 w-56 rounded-xl bg-ink px-3 py-2 text-xs font-semibold text-white shadow-lg">{msg}</span>}
    </span>
  );
}
