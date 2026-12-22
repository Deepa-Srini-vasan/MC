"use client";

import { useEffect, useState } from "react";
import { ProductCardView } from "../ProductCardView";
import type { PublicCard } from "@/lib/content/cards";
import { useT } from "@/i18n/client";

const KEY = "nfz_recent_v1";
const MAX = 12;

function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, MAX) : [];
  } catch {
    return [];
  }
}

/** Records a product view (most recent first, last 12 kept). Renders nothing. */
export function RecordView({ productId }: { productId: string }) {
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify([productId, ...readRecent().filter((x) => x !== productId)].slice(0, MAX)));
    } catch {}
  }, [productId]);
  return null;
}

/** "Recently viewed" strip from this browser's history. Hidden when there's nothing to show. */
export function RecentlyViewed({ excludeId, className = "" }: { excludeId?: string; className?: string }) {
  const t = useT();
  const [cards, setCards] = useState<PublicCard[] | null>(null);
  useEffect(() => {
    const ids = readRecent().filter((x) => x !== excludeId);
    if (!ids.length) return setCards([]);
    let live = true;
    fetch(`/api/products/cards?ids=${encodeURIComponent(ids.join(","))}`)
      .then((r) => (r.ok ? r.json() : { cards: [] }))
      .then((j) => live && setCards(Array.isArray(j.cards) ? j.cards : []))
      .catch(() => live && setCards([]));
    return () => {
      live = false;
    };
  }, [excludeId]);
  if (!cards?.length) return null;
  return (
    <section aria-labelledby="recent-h" className={`grid gap-5 ${className}`}>
      <div className="grid gap-1">
        <span className="text-sm font-bold uppercase tracking-[.22em] text-grain-700">{t("card.recent.kicker")}</span>
        <h2 id="recent-h" className="text-2xl sm:text-3xl">{t("card.recent.title")}</h2>
      </div>
      <ul className="no-scrollbar -mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
        {cards.map((c) => (
          <li key={c.id} className="[&>article]:h-full w-[46%] shrink-0 snap-start sm:w-[31%] lg:w-[23%] xl:w-[18%]">
            <ProductCardView c={c} />
          </li>
        ))}
      </ul>
    </section>
  );
}
