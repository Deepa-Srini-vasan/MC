import type { Metadata } from "next";
import { getT } from "@/i18n/server";
import { CartContents } from "@/components/CartContents";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("cart.pageTitle"), robots: { index: false } };
}

/** Full cart page: the same lines, offers and totals as the slide-out cart, with room to compare and change sizes. */
export default async function CartPage() {
  const t = await getT();
  return (
    <div className="wrap grid gap-6 py-10">
      <h1 className="text-3xl font-bold">{t("cart.pageTitle")}</h1>
      <CartContents layout="page" active />
    </div>
  );
}
