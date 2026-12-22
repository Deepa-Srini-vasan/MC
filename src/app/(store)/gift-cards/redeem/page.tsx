import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth/auth";
import { rupees } from "@/lib/core/money";
import { walletBalance } from "@/lib/payments/wallet";
import { RedeemBox } from "../RedeemBox";
import { getT } from "@/i18n/server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("giftCards.redeem.metaTitle"), robots: { index: false } };
}

export default async function RedeemPage() {
  const [user, t] = await Promise.all([currentUser(), getT()]);
  if (!user) redirect("/login?next=/gift-cards/redeem");
  const balance = await walletBalance(user.id);
  return (
    <div className="wrap grid place-items-center py-14">
      <div className="card grid w-full max-w-md gap-5 p-6">
        <div className="grid gap-1">
          <p className="text-3xl" aria-hidden>🎁</p>
          <h1 className="font-display text-2xl font-bold text-leaf-800">{t("giftCards.redeem.title")}</h1>
          <p className="text-sm text-ink-soft">{t("giftCards.redeem.intro")}</p>
        </div>
        <RedeemBox />
        <p className="text-sm">{t("giftCards.redeem.balance")} <b className="tnum">{rupees(balance, { decimals: true })}</b> · <Link href="/account#wallet" className="font-bold text-leaf-700 underline">{t("giftCards.redeem.seeWallet")}</Link></p>
        <p className="text-xs text-ink-faint">{t("giftCards.redeem.note")}</p>
      </div>
    </div>
  );
}
