import Link from "next/link";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { cardsByIds } from "@/lib/catalog";
import { WishlistView } from "./WishlistView";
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
    <div className="wrap grid gap-6 py-10">
      <div>
        {user && <Link href="/account" className="text-sm text-ink-soft hover:underline">← {t("account.backToAccount")}</Link>}
        <h1 className="text-3xl font-bold">{t("account.meta.wishlist")}</h1>
        <p className="text-ink-soft">{t("account.wishlist.intro")}</p>
      </div>
      <WishlistView initial={cards} loggedIn={!!user} />
    </div>
  );
}
