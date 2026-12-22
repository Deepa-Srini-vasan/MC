"use client";

import Link from "next/link";
import { useEffect } from "react";
import { initWishlist, useWishlist } from "@/lib/orders/wishlistClient";
import { UI_ICONS } from "@/lib/catalog/categoryIcons";
import { useT } from "@/i18n/client";

/**
 * Header heart with a count. `loggedIn` comes from the server, so after OTP login (router.refresh)
 * or logout the wishlist reloads, and a guest list saved on this device is merged into the account.
 */
export function WishlistLink({ loggedIn, className = "" }: { loggedIn: boolean; className?: string }) {
  const t = useT();
  const { ids, ready, loggedIn: storeLoggedIn } = useWishlist();
  useEffect(() => {
    if (ready && loggedIn !== storeLoggedIn) initWishlist(true);
  }, [ready, loggedIn, storeLoggedIn]);
  const count = ready ? ids.length : 0;
  return (
    <Link
      href="/account/wishlist"
      aria-label={t("card.wishlist.link", { count })}
      className={`relative grid h-9 w-9 shrink-0 sm:h-11 sm:w-11 place-items-center rounded-full transition-colors ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={UI_ICONS.heart} alt="" className={`h-[26px] w-[26px] transition ${count > 0 ? "" : "opacity-90 saturate-[.85]"}`} />
      {count > 0 && (
        <span className="tnum absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-[#c2502b] px-1 text-[11px] font-extrabold text-white">{count}</span>
      )}
    </Link>
  );
}
