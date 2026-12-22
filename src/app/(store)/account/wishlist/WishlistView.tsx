"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ProductCardView } from "@/components/ProductCardView";
import { setWishlisted, useWishlist } from "@/lib/orders/wishlistClient";
import type { PublicCard } from "@/lib/content/cards";
import { useT } from "@/i18n/client";

/**
 * Logged in: server-rendered cards, kept in step with the hearts (removals hide at once; a guest
 * list merged on login triggers a refresh). Guests: cards for the list saved on this device.
 */
export function WishlistView({ initial, loggedIn }: { initial: PublicCard[]; loggedIn: boolean }) {
  const router = useRouter();
  const t = useT();
  const { ids, ready, loggedIn: storeLoggedIn } = useWishlist();
  const [guestCards, setGuestCards] = useState<PublicCard[] | null>(null);
  const refreshed = useRef(false);

  useEffect(() => {
    if (!ready || !loggedIn || !storeLoggedIn || refreshed.current) return;
    const known = new Set(initial.map((c) => c.id));
    if (ids.some((id) => !known.has(id))) {
      refreshed.current = true;
      router.refresh();
    }
  }, [ready, loggedIn, storeLoggedIn, ids, initial, router]);

  // Guests: fetch cards for ids not loaded yet (removals just filter).
  const missing = !loggedIn && ready ? ids.filter((id) => !guestCards?.some((c) => c.id === id)).join(",") : "";
  useEffect(() => {
    if (loggedIn || !ready) return;
    if (!missing) return setGuestCards((g) => g ?? []);
    let live = true;
    fetch(`/api/products/cards?ids=${encodeURIComponent(missing)}`)
      .then((r) => (r.ok ? r.json() : { cards: [] }))
      .then((j: { cards?: PublicCard[] }) => live && setGuestCards((g) => [...(g ?? []), ...(j.cards ?? [])]))
      .catch(() => live && setGuestCards((g) => g ?? []));
    return () => {
      live = false;
    };
  }, [loggedIn, ready, missing]);

  const source = loggedIn ? initial : guestCards;
  let cards = source;
  if (source && ready && storeLoggedIn === loggedIn) {
    const byId = new Map(source.map((c) => [c.id, c]));
    cards = loggedIn ? source.filter((c) => ids.includes(c.id)) : ids.map((id) => byId.get(id)).filter((c): c is PublicCard => !!c);
  }

  return (
    <div className="grid gap-5">
      {!loggedIn && (
        <div className="card flex flex-wrap items-center justify-between gap-3 bg-grain-50 p-4">
          <p className="text-sm">{t("account.wishlist.deviceOnly")}</p>
          <Link href="/login?next=/account/wishlist" className="btn-primary">{t("account.wishlist.logIn")}</Link>
        </div>
      )}
      {cards === null ? (
        <div className="h-64" aria-busy="true" />
      ) : cards.length === 0 ? (
        <div className="card grid justify-items-start gap-3 p-6">
          <p>{t("account.wishlist.empty")}</p>
          <Link href="/c/all" className="btn-primary">{t("account.wishlist.browse")}</Link>
        </div>
      ) : (
        <>
          <p className="text-sm text-ink-soft">{t("common.items", { count: cards.length })}</p>
          <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            {cards.map((c) => (
              <li key={c.id} className="[&>article]:h-full">
                <ProductCardView c={c} showStock>
                  <button type="button" onClick={() => setWishlisted(c.id, false)} className="mt-2 text-sm font-bold text-ink-soft underline hover:text-[#c2502b]">
                    {t("common.remove")}<span className="sr-only"> {t("account.wishlist.removeSr", { name: c.name })}</span>
                  </button>
                </ProductCardView>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
