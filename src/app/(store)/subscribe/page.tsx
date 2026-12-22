import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/core/db";
import { visibleProductWhere } from "@/lib/catalog/catalog";
import { currentUser } from "@/lib/auth/auth";
import { getSettings } from "@/lib/core/settings";
import { INDIAN_STATES } from "@/lib/shipping/shipping";
import { FREQUENCIES } from "@/lib/orders/subscriptions";
import { SubscribeClient } from "./SubscribeClient";
import { getT } from "@/i18n/server";
import { localizeProduct } from "@/lib/core/translate";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("account.meta.subscribe"), robots: { index: false } };
}

export default async function SubscribePage({ searchParams }: { searchParams: Promise<{ v?: string; q?: string; f?: string }> }) {
  const sp = await searchParams;
  const variant = sp.v ? await db.variant.findFirst({ where: { id: sp.v, isActive: true, product: visibleProductWhere() }, include: { product: true } }) : null;
  if (!variant) notFound();
  const [user, settings, t, product] = await Promise.all([currentUser(), getSettings(), getT(), localizeProduct(variant.product)]);
  const addresses = user ? await db.address.findMany({ where: { userId: user.id } }) : [];
  return (
    <div className="wrap grid max-w-4xl gap-6 py-10">
      <div>
        <Link href={`/p/${variant.product.slug}`} className="text-sm text-ink-soft hover:underline">← {product.name}</Link>
        <h1 className="text-3xl font-bold">{t("account.subscribe.title", { pct: settings.subscriptionDiscountPct })}</h1>
        <p className="text-ink-soft">{t("account.subscribe.intro")}</p>
      </div>
      <SubscribeClient
        variant={{ id: variant.id, name: product.name, label: variant.label }}
        initialQty={Math.min(20, Math.max(1, Number(sp.q) || 1))}
        initialFreq={FREQUENCIES.some((f) => f.days === Number(sp.f)) ? Number(sp.f) : 30}
        frequencies={FREQUENCIES.map((f) => ({ days: f.days, label: t.dyn(`account.subs.freq.d${f.days}`, undefined, f.label) }))}
        user={user ? { phone: user.phone, name: user.name } : null}
        addresses={addresses.map((a) => ({ id: a.id, text: `${a.name} · ${a.line1}, ${a.city} ${a.pincode}` }))}
        states={INDIAN_STATES}
      />
    </div>
  );
}
