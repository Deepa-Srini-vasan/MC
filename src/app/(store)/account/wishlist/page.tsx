import type { Metadata } from "next";
import { db } from "@/lib/core/db";
import { currentUser } from "@/lib/auth/auth";
import { cardsByIds } from "@/lib/catalog/catalog";
import { WishlistView } from "./WishlistView";
import { AccountHeading } from "../AccountHeading";
import { getT } from "@/i18n/server";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("account.meta.wishlist"), robots: { index: false } };
}

export default async function WishlistPage() {
  const user = await currentUser();
  const ids = user
    ? (await db.wishlistItem.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, select: { productId: true } })).map((w) => w.productId)
    : [];
  const [cards, t] = await Promise.all([cardsByIds(ids), getT()]);
  return (
    <>
      <AccountHeading icon="wishlist" title={t("account.meta.wishlist")} sub={t("account.wishlist.intro")} />
      <div className="acct-panel acct-cards grid min-w-0 gap-6">
      <WishlistView initial={cards} loggedIn={!!user} />
      </div>
    </>
  );
}
