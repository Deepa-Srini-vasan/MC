"use client";

import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/i18n/client";
import { ProductImage } from "./ProductImage";
import { rupees } from "@/lib/core/money";

type Item = { slug: string; name: string; imageUrl: string | null; imageColor: string; pricePaise: number | null; label: string | null };

/**
 * Search box with suggestions as you type (from /api/products/suggest). Arrow keys move through them, Enter opens
 * one, Escape closes the list. Without JavaScript it is a plain search box posting to /search.
 */
export function SearchSuggest({ id, className, placeholder, inputRef, onDone }: { id: string; className?: string; placeholder?: string; inputRef?: RefObject<HTMLInputElement | null>; onDone?: () => void }) {
  const t = useT();
  const router = useRouter();
  const listId = useId();
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [dym, setDym] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const seq = useRef(0);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setItems([]);
      setDym(null);
      return;
    }
    const n = ++seq.current;
    const timer = setTimeout(async () => {
      const r = await fetch(`/api/products/suggest?q=${encodeURIComponent(term)}`).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (n !== seq.current || !r) return; // a newer keystroke won
      setItems(r.items ?? []);
      setDym(r.didYouMean ?? null);
      setActive(-1);
      setOpen(true);
    }, 180);
    return () => clearTimeout(timer);
  }, [q]);

  const go = (href: string) => {
    setOpen(false);
    onDone?.();
    router.push(href);
  };
  const showList = open && q.trim().length >= 2 && (items.length > 0 || !!dym);

  return (
    <div className="relative">
      <input
        ref={inputRef} id={id} name="q" value={q} autoComplete="off" className={className} placeholder={placeholder}
        role="combobox" aria-expanded={showList} aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!showList) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(-1, a - 1)); }
          else if (e.key === "Enter" && active >= 0) { e.preventDefault(); go(`/p/${items[active].slug}`); }
          else if (e.key === "Escape") { e.stopPropagation(); setOpen(false); }
        }}
      />
      {showList && (
        <ul id={listId} role="listbox" aria-label={t("header.suggestions")} className="absolute inset-x-0 top-full z-50 mt-1 max-h-[70vh] overflow-auto rounded-2xl border border-line bg-white p-1 shadow-lg">
          {items.map((it, i) => (
            <li key={it.slug} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
              <a href={`/p/${it.slug}`} onMouseDown={(e) => e.preventDefault()} onClick={(e) => { e.preventDefault(); go(`/p/${it.slug}`); }}
                className={`flex items-center gap-3 rounded-xl px-2 py-1.5 text-sm ${i === active ? "bg-leaf-50" : "hover:bg-leaf-50"}`}>
                <span className="w-10 shrink-0"><ProductImage name={it.name} color={it.imageColor} imageUrl={it.imageUrl} compact className="!rounded-lg !object-contain bg-[#fdf6e9]" /></span>
                <span className="min-w-0 flex-1 truncate">{it.name}{it.label ? <span className="text-ink-soft"> · {it.label}</span> : null}</span>
                {it.pricePaise != null && <span className="tnum shrink-0 font-semibold">{rupees(it.pricePaise)}</span>}
              </a>
            </li>
          ))}
          {!items.length && dym && (
            <li role="option" aria-selected={false}>
              <a href={`/search?q=${encodeURIComponent(dym)}`} onMouseDown={(e) => e.preventDefault()} onClick={(e) => { e.preventDefault(); go(`/search?q=${encodeURIComponent(dym)}`); }} className="block rounded-xl px-2 py-2 text-sm hover:bg-leaf-50">
                {t("header.didYouMean", { q: dym })}
              </a>
            </li>
          )}
          {items.length > 0 && (
            <li role="option" aria-selected={false}>
              <a href={`/search?q=${encodeURIComponent(q.trim())}`} onMouseDown={(e) => e.preventDefault()} onClick={(e) => { e.preventDefault(); go(`/search?q=${encodeURIComponent(q.trim())}`); }} className="block rounded-xl px-2 py-2 text-sm font-semibold text-leaf-800 hover:bg-leaf-50">
                {t("header.seeAllResults", { q: q.trim() })}
              </a>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
