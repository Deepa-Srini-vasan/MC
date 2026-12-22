"use client";

import { useState } from "react";
import { UI_ICONS } from "@/lib/catalog/categoryIcons";
import { setWishlisted, useWishlist } from "@/lib/orders/wishlistClient";
import { useT } from "@/i18n/client";

export function HeartIcon({ filled, className = "h-5 w-5" }: { filled?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden>
      <path d="M12 20.5s-7.5-4.6-9.2-9.4C1.6 7.6 3.9 4 7.4 4c2 0 3.5 1.1 4.6 2.7C13.1 5.1 14.6 4 16.6 4c3.5 0 5.8 3.6 4.6 7.1-1.7 4.8-9.2 9.4-9.2 9.4Z" />
    </svg>
  );
}

/** Heart toggle. "icon" sits on a product image; "full" is a labelled button for the product page. */
export function WishlistHeart({ productId, name, variant = "icon", className = "" }: { productId: string; name: string; variant?: "icon" | "full"; className?: string }) {
  const t = useT();
  const { ids, loggedIn, ready } = useWishlist();
  const on = ids.includes(productId);
  const [msg, setMsg] = useState("");

  async function toggle() {
    const now = await setWishlisted(productId, !on);
    if (now === on) setMsg(t("card.wishlist.failed"));
    else setMsg(now ? t(loggedIn ? "card.wishlist.saved" : "card.wishlist.savedDevice", { name }) : t("card.wishlist.removed", { name }));
  }

  const label = on ? t("card.wishlist.removeLabel", { name }) : t("card.wishlist.saveLabel", { name });
  return (
    <>
      {variant === "icon" ? (
        <button
          type="button"
          onClick={toggle}
          aria-pressed={on}
          aria-label={label}
          title={on ? t("card.wishlist.savedTitle") : t("card.wishlist.save")}
          disabled={!ready}
          className={`group/heart grid h-10 w-10 place-items-center rounded-full bg-white/95 shadow-[0_4px_12px_-6px_rgba(43,35,80,.6)] ring-1 ring-line transition hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-leaf-500 disabled:cursor-default disabled:hover:scale-100 ${on ? "text-[#c2502b]" : "text-ink-soft hover:text-[#c2502b]"} ${className}`}
        >
          {/* 3D heart: greyed out until saved, full colour once saved. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={UI_ICONS.heart} alt="" className={`h-[22px] w-[22px] transition duration-200 ${on ? "scale-110" : "opacity-45 grayscale group-hover/heart:opacity-80 group-hover/heart:grayscale-0"}`} />
        </button>
      ) : (
        <button
          type="button"
          onClick={toggle}
          aria-pressed={on}
          aria-label={label}
          disabled={!ready}
          className={`btn-ghost gap-2 ${on ? "text-[#c2502b]" : ""} ${className}`}
        >
          <HeartIcon filled={on} />
          <span className="min-w-[10ch] text-left">{on ? t("card.wishlist.savedShort") : t("card.wishlist.save")}</span>
        </button>
      )}
      <span role="status" aria-live="polite" className="sr-only">{msg}</span>
    </>
  );
}
