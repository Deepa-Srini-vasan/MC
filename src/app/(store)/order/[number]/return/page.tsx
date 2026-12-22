import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/core/db";
import { currentUser } from "@/lib/auth/auth";
import {
  CHANGED_MIND_PICKUP_FEE_PAISE, MAX_PHOTOS, NO_PICKUP_BELOW_PAISE, PHOTO_REQUIRED, POINTS_BONUS_PCT, RETURN_REASONS, RETURN_REASON_LABEL,
  RETURN_WINDOW_DAYS, exchangeOptions, returnEligibility, typesFor,
} from "@/lib/orders/returns";
import { ReturnForm } from "./ReturnForm";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";
import type { TFn } from "@/i18n/core";
import type { TKey } from "@/i18n/types";
import type { Locale } from "@/i18n/config";
import { rich } from "../../../account/rich";
import { localizeProducts } from "@/lib/core/translate";

/** returnEligibility() explains itself in English; show the same reason in the visitor's language. */
function whyText(t: TFn<TKey>, locale: Locale, elig: { why: string | null; windowEndsAt: Date | null; openCount: number }) {
  const why = elig.why ?? "";
  if (why.startsWith("Returns open once")) return t("order.returnPage.why.notDelivered");
  if (why.startsWith("Business orders")) return t("order.returnPage.why.business");
  if (why.startsWith("We couldn't find the delivery date")) return t("order.returnPage.why.noDate");
  if (why.startsWith("Returns for this order closed") && elig.windowEndsAt)
    return t("order.returnPage.why.closed", { date: formatDate(elig.windowEndsAt, locale), days: Math.max(...Object.values(RETURN_WINDOW_DAYS)) });
  if (why.startsWith("You already have")) return t("order.returnPage.why.tooMany", { count: elig.openCount });
  if (why.startsWith("Every item on this order")) return t("order.returnPage.why.allClaimed");
  return why;
}

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("order.meta.return"), robots: { index: false } };
}

export default async function ReturnPage({ params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  const user = await currentUser();
  if (!user) redirect(`/login?next=/order/${encodeURIComponent(number)}/return`);
  const order = await db.order.findFirst({ where: { number, userId: user.id }, include: { items: true } });
  if (!order) notFound();
  const elig = await returnEligibility(order);
  const [t, locale] = await Promise.all([getT(), getLocale()]);

  if (!elig.ok) {
    return (
      <div className="wrap grid max-w-2xl gap-4 py-10">
        <Link href={`/order/${order.number}`} className="text-sm text-ink-soft hover:underline">← {t("order.returnPage.backTo", { number: order.number })}</Link>
        <div className="card grid gap-3 p-6">
          <h1 className="text-2xl font-bold">{t("order.meta.return")}</h1>
          <p>{whyText(t, locale, elig)}</p>
          <p className="text-sm text-ink-soft">{t("order.returnPage.help")}</p>
        </div>
      </div>
    );
  }

  const sub = Math.max(1, order.subtotalPaise);
  const items = await Promise.all(
    order.items.map(async (i) => ({
      id: i.id,
      name: i.productName,
      label: i.variantLabel,
      max: elig.remaining.get(i.id) ?? 0,
      unitPaise: i.unitPaise,
      // Price per unit after the order's coupon/points discount, for the estimate shown while choosing.
      netUnitPaise: Math.max(0, i.unitPaise - Math.round(((order.discountPaise + order.pointsValuePaise) * i.unitPaise) / sub)),
      exchange: await exchangeOptions(i.unitPaise, i.variantId),
    })),
  );
  // Exchange choices are "Product · pack"; show the product part in the visitor's language.
  const exNames = new Map(
    (await localizeProducts(items.flatMap((i) => i.exchange.map((x) => ({ id: x.productId, name: x.name.split(" · ")[0] }))))).map((p) => [p.id, p.name]),
  );
  for (const i of items) for (const x of i.exchange) {
    const [, ...rest] = x.name.split(" · ");
    const tr = exNames.get(x.productId);
    if (tr) x.name = [tr, ...rest].join(" · ");
  }

  return (
    <div className="wrap grid max-w-3xl gap-6 py-10">
      <div>
        <Link href={`/order/${order.number}`} className="text-sm text-ink-soft hover:underline">← {t("order.returnPage.backTo", { number: order.number })}</Link>
        <h1 className="mt-1 text-3xl font-bold">{t("order.meta.return")}</h1>
        <p className="mt-1 text-ink-soft">
          {rich(t("order.returnPage.intro"), { date: <b className="text-ink">{formatDate(elig.windowEndsAt!, locale)}</b> })}
        </p>
      </div>
      <ReturnForm
        orderNumber={order.number}
        cod={order.paymentMethod === "COD"}
        items={items}
        reasons={RETURN_REASONS.map((r) => ({ key: r, label: t.dyn(`order.returnReason.${r}`, undefined, RETURN_REASON_LABEL[r]), types: typesFor(r), photo: (PHOTO_REQUIRED as string[]).includes(r), days: RETURN_WINDOW_DAYS[r] }))}
        pointsBonusPct={POINTS_BONUS_PCT}
        pickupFeePaise={CHANGED_MIND_PICKUP_FEE_PAISE}
        maxPhotos={MAX_PHOTOS}
      />
      <section className="card grid gap-2 p-5 text-sm text-ink-soft">
        <h2 className="font-bold text-ink">{t("order.returnPage.policyTitle")}</h2>
        <ul className="grid list-disc gap-1 pl-5">
          <li>{t("order.returnPage.policy1")}</li>
          <li>{t("order.returnPage.policy2")}</li>
          <li>{t("order.returnPage.policy3", { fee: CHANGED_MIND_PICKUP_FEE_PAISE / 100 })}</li>
          <li>{t("order.returnPage.policy4", { amount: NO_PICKUP_BELOW_PAISE / 100 })}</li>
          <li>{t("order.returnPage.policy5")}</li>
        </ul>
      </section>
    </div>
  );
}
