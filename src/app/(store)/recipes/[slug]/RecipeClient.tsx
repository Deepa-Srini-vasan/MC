"use client";

import { useEffect, useState } from "react";
import { useCart } from "@/components/cart";
import { ProductCardView } from "@/components/ProductCardView";
import type { PublicCard } from "@/lib/content/cards";
import { useT } from "@/i18n/client";

/** Counts a view a few seconds after the page opens, once per tab session. Renders nothing. */
export function ViewCounter({ slug }: { slug: string }) {
  useEffect(() => {
    const key = `nfz_viewed_${slug}`;
    try {
      if (sessionStorage.getItem(key)) return;
    } catch {}
    const t = setTimeout(() => {
      try { sessionStorage.setItem(key, "1"); } catch {}
      fetch(`/recipes/${encodeURIComponent(slug)}/view`, { method: "POST", keepalive: true }).catch(() => {});
    }, 4000);
    return () => clearTimeout(t);
  }, [slug]);
  return null;
}

/** Tick-off ingredient list (just for the cook; nothing is saved). */
export function IngredientChecklist({ items }: { items: string[] }) {
  const [done, setDone] = useState<boolean[]>(() => items.map(() => false));
  return (
    <ul className="grid gap-2">
      {items.map((it, i) => (
        <li key={i}>
          <label className="flex cursor-pointer items-start gap-3 rounded-2xl px-2 py-1.5 hover:bg-grain-50">
            <input
              type="checkbox"
              checked={done[i]}
              onChange={() => setDone((d) => d.map((x, j) => (j === i ? !x : x)))}
              className="mt-1 h-5 w-5 shrink-0 accent-leaf-700 print:hidden"
            />
            <span className="hidden print:inline" aria-hidden>☐</span>
            <span className={done[i] ? "text-ink-faint line-through" : ""}>{it}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}

export function ShareButtons({ url, title }: { url: string; title: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const wa = `https://wa.me/?text=${encodeURIComponent(`${title} – ${url}`)}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt(t("recipes.share.copyPrompt"), url);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      <a href={wa} target="_blank" rel="noopener noreferrer" className="btn-ghost py-2 text-sm">
        <svg viewBox="0 0 24 24" className="h-4 w-4 fill-[#25D366]" aria-hidden><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2m0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2m4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.6.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2s.2-1.1.1-1.2z" /></svg>
        {t("recipes.share.whatsapp")}<span className="sr-only"> {t("recipes.share.newTab")}</span>
      </a>
      <button type="button" onClick={copy} className="btn-ghost py-2 text-sm">{copied ? t("recipes.share.copied") : t("recipes.share.copy")}</button>
      <button type="button" onClick={() => window.print()} className="btn-ghost py-2 text-sm">{t("recipes.share.print")}</button>
      <span role="status" className="sr-only">{copied ? t("recipes.share.copiedSr") : ""}</span>
    </div>
  );
}

/** "Shop this recipe": product cards plus one button that adds every in-stock product. */
export function ShopRecipe({ cards }: { cards: PublicCard[] }) {
  const { addMany } = useCart();
  const t = useT();
  const inStock = cards.filter((c) => c.inStock);
  return (
    <div className="grid gap-4">
      {inStock.length > 1 && (
        <button
          type="button"
          className="btn-primary w-full sm:w-max"
          onClick={() => addMany(inStock.map((c) => ({ variantId: c.variant.id, qty: 1 })), t("recipes.share.addedAll", { count: inStock.length }))}
        >
          {t("recipes.share.addAll", { count: inStock.length })}
        </button>
      )}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
        {cards.map((c) => <ProductCardView key={c.id} c={c} />)}
      </div>
    </div>
  );
}
