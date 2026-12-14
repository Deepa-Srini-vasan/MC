import type { Metadata } from "next";
import { getT } from "@/i18n/server";
import { RestoreCart } from "./RestoreCart";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("cart.title"), robots: { index: false } };
}

export default async function RestorePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <div className="wrap grid place-items-center py-20">
      <RestoreCart token={token} />
    </div>
  );
}
