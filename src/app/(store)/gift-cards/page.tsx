import Link from "next/link";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth/auth";
import { razorpayEnabled, testPaymentsEnabled } from "@/lib/payments/payments";
import { GIFT_AMOUNTS_PAISE, GIFT_MAX_PAISE, GIFT_MIN_PAISE, validityMonths } from "@/lib/payments/giftCards";
import { GiftCardBuyClient } from "./GiftCardBuyClient";
import { getT, getLocale } from "@/i18n/server";
import { localeAlternates, ogLocale } from "@/i18n/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const title = t("giftCards.page.metaTitle");
  const description = t("giftCards.page.metaDesc");
  return {
    title,
    description,
    alternates: await localeAlternates("/gift-cards", locale),
    openGraph: { type: "website", title, description, url: "/gift-cards", locale: ogLocale(locale) },
  };
}

export default async function GiftCardsPage() {
  const [user, months, t] = await Promise.all([currentUser(), validityMonths(), getT()]);
  const mode = razorpayEnabled() ? "razorpay" : testPaymentsEnabled() ? "test" : "none";
  return (
    <div className="wrap grid gap-8 py-10">
      <header className="grid gap-2 text-center">
        <p className="text-4xl" aria-hidden>🎁</p>
        <h1 className="font-display text-3xl font-bold tracking-tight text-leaf-800 sm:text-4xl">{t("giftCards.page.title")}</h1>
        <p className="mx-auto max-w-xl text-ink-soft">
          {t("giftCards.page.intro")}
        </p>
        <p className="text-sm">
          {t("giftCards.page.gotOne")} <Link href="/gift-cards/redeem" className="font-bold text-leaf-700 underline">{t("giftCards.page.addToWallet")}</Link>
        </p>
      </header>
      <GiftCardBuyClient
        user={user ? { name: user.name } : null}
        amounts={[...GIFT_AMOUNTS_PAISE]}
        min={GIFT_MIN_PAISE}
        max={GIFT_MAX_PAISE}
        mode={mode}
      />
      <section className="mx-auto grid max-w-3xl gap-3 text-sm text-ink-soft sm:grid-cols-3" aria-label={t("giftCards.page.howAria")}>
        <div className="card p-4"><b className="block text-ink">{t("giftCards.page.howWhatsappTitle")}</b>{t("giftCards.page.howWhatsapp")}</div>
        <div className="card p-4"><b className="block text-ink">{t("giftCards.page.howValidTitle", { count: months })}</b>{t("giftCards.page.howValid")}</div>
        <div className="card p-4"><b className="block text-ink">{t("giftCards.page.howGstTitle")}</b>{t("giftCards.page.howGst")}</div>
      </section>
    </div>
  );
}
