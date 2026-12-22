import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/core/db";
import { visibleProductWhere } from "@/lib/catalog/catalog";
import { currentUser } from "@/lib/auth/auth";
import { cancelBlock } from "@/lib/orders/orderSelfServiceRules";
import { expirePoints, pointsBalance } from "@/lib/marketing/loyalty";
import { getSettings } from "@/lib/core/settings";
import { setReminders } from "./actions";
import { BuyAgainRow, type BuyAgainItem } from "./BuyAgainRow";
import { StockAlertsCard } from "./StockAlertsCard";
import { PushOptIn } from "@/components/pwa/PushOptIn";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";
import { localizeProducts } from "@/lib/core/translate";
import { rich } from "./rich";
import { AccountIcon, type AccountIconName } from "@/lib/content/accountIcons";
import { OrderCard } from "./OrderCard";


/** The customer's 6 most-ordered products (by units), each with the pack they buy most, or another pack still on sale. */
async function mostOrdered(userId: string): Promise<BuyAgainItem[]> {
  const rows = await db.orderItem.groupBy({
    by: ["variantId"],
    where: { order: { userId, status: { notIn: ["PENDING_PAYMENT", "CANCELLED"] } } },
    _sum: { qty: true },
  });
  if (!rows.length) return [];
  const now = new Date();
  const stockOf = (v: { batches: { qtyOnHand: number }[] }) => v.batches.reduce((s, b) => s + b.qtyOnHand, 0);
  const ordered = await db.variant.findMany({ where: { id: { in: rows.map((r) => r.variantId) } }, select: { id: true, productId: true } });
  const units = new Map<string, { units: number; variants: Map<string, number> }>();
  for (const r of rows) {
    const pid = ordered.find((v) => v.id === r.variantId)?.productId;
    if (!pid) continue;
    const u = units.get(pid) ?? { units: 0, variants: new Map() };
    u.units += r._sum.qty ?? 0;
    u.variants.set(r.variantId, r._sum.qty ?? 0);
    units.set(pid, u);
  }
  const products = await db.product.findMany({
    where: { id: { in: [...units.keys()] }, ...visibleProductWhere(now) },
    select: {
      id: true, slug: true, name: true, imageColor: true, imageUrl: true,
      variants: { where: { isActive: true }, select: { id: true, label: true, pricePaise: true, batches: { where: { expiryDate: { gt: now }, qtyOnHand: { gt: 0 }, recalledAt: null }, select: { qtyOnHand: true } } } },
    },
  });
  const localized = await localizeProducts(products);
  return localized
    .filter((p) => p.variants.length)
    .sort((a, b) => units.get(b.id)!.units - units.get(a.id)!.units)
    .slice(0, 6)
    .map((p) => {
      const mine = units.get(p.id)!.variants;
      // Their usual pack if it's in stock, else any pack in stock, else their usual pack (shown as out of stock).
      const ranked = [...p.variants].sort((a, b) => (mine.get(b.id) ?? 0) - (mine.get(a.id) ?? 0));
      const v = ranked.find((x) => (mine.get(x.id) ?? 0) > 0 && stockOf(x) > 0) ?? ranked.find((x) => stockOf(x) > 0) ?? ranked[0];
      return { variantId: v.id, slug: p.slug, name: p.name, label: v.label, pricePaise: v.pricePaise, imageColor: p.imageColor, imageUrl: p.imageUrl, inStock: stockOf(v) > 0 };
    });
}

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("account.meta.account"), robots: { index: false } };
}

/** Pastel tile colours for the overview's quick-number board. */
const TILE = [
  "bg-gradient-to-br from-leaf-700 to-leaf-500 text-white",
  "bg-gradient-to-br from-[#fff4d6] to-[#ffe7a8]",
  "bg-gradient-to-br from-[#ffeede] to-[#ffd9bd]",
  "bg-gradient-to-br from-[#eaf6e2] to-[#d6edc6]",
];

/**
 * My account → overview. A welcome banner, a board of quick numbers, the latest orders with a progress
 * bar, buy-again, and the small settings. Full lists live in their own sections (orders, rewards, …),
 * which open beside the account menu (see layout.tsx).
 */
export default async function AccountPage() {
  const user = await currentUser();
  if (!user) redirect("/login?next=/account");
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  await expirePoints(user.id);
  const [balance, settings, activeSubs, orderCount, recent, addresses, buyAgain, pendingDeletion] = await Promise.all([
    pointsBalance(user.id),
    getSettings(),
    db.subscription.count({ where: { userId: user.id, status: { not: "CANCELLED" } } }),
    db.order.count({ where: { userId: user.id } }),
    db.order.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 3, include: { items: { select: { productName: true, qty: true } } } }),
    db.address.findMany({ where: { userId: user.id }, orderBy: { isDefault: "desc" }, take: 2 }),
    mostOrdered(user.id),
    db.dataRequest.findFirst({ where: { userId: user.id, type: "DELETION", status: "SCHEDULED" }, select: { scheduledFor: true } }),
  ]);
  const tierName = t.dyn(`account.tier.names.${user.loyaltyTier}`, undefined, user.loyaltyTier.charAt(0) + user.loyaltyTier.slice(1).toLowerCase());
  const first = user.name?.trim().split(/\s+/)[0];
  const worth = Math.floor(balance); // 1 point = ₹1 (see account.dash.pointsWorth)
  const tiles: { href: string; label: string; value: string; sub: string; icon: AccountIconName }[] = [
    { href: "/account/orders", label: t("account.dash.statOrders"), value: String(orderCount), sub: t("account.dash.myOrders"), icon: "stat-orders" },
    { href: "/account/rewards", label: t("account.dash.points"), value: String(balance), sub: t("account.dash.pointsWorthShort", { amount: worth }), icon: "stat-points" },
    { href: "/account/rewards", label: t("account.dash.statTier"), value: tierName, sub: t("account.dash.rewards"), icon: "stat-tier" },
    { href: "/account/subscriptions", label: t("account.dash.statSubs"), value: String(activeSubs), sub: activeSubs ? t("account.dash.subsActive", { count: activeSubs }) : t("account.dash.subsPitch"), icon: "stat-subs" },
  ];
  return (
    <>
      {/* Welcome banner over the client's millet-world picture */}
      <section className="relative isolate overflow-hidden rounded-[28px] bg-leaf-800 text-white shadow-[0_22px_40px_-26px_rgba(20,40,10,.9)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/world/bg-1200.webp" alt="" aria-hidden className="absolute inset-0 -z-10 h-full w-full object-cover object-[70%_60%]" />
        <span aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-leaf-900/95 via-leaf-800/80 to-leaf-800/10" />
        <div className="grid max-w-xl gap-3 p-5 sm:p-6">
          <span className="inline-flex w-max items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-bold backdrop-blur"><AccountIcon name="tier" className="h-4 w-4" />{tierName}</span>
          <h1 className="text-3xl font-bold leading-tight sm:text-4xl">{first ? t("account.dash.hello", { name: first }) : t("account.dash.helloGuest")}</h1>
          <p className="text-sm text-white/85 sm:text-base">{t("account.dash.welcomeSub")}</p>
          <div className="mt-1 flex flex-wrap gap-2">
            <Link href="/c/all" className="rounded-full bg-grain-500 px-5 py-2.5 text-sm font-bold text-ink shadow-[0_4px_0_rgba(120,80,0,.45)] transition hover:-translate-y-0.5">{t("account.dash.startShopping")}</Link>
            <Link href="/account/orders" className="rounded-full bg-white/15 px-5 py-2.5 text-sm font-bold backdrop-blur transition hover:bg-white/25">{t("account.dash.myOrders")}</Link>
          </div>
        </div>
      </section>

      {/* Quick-number board */}
      <ul className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {tiles.map((s, i) => (
          <li key={s.label} className="min-w-0">
            <Link href={s.href} className={`group relative grid h-full min-h-[9rem] content-between gap-3 overflow-hidden rounded-3xl p-4 shadow-[0_12px_24px_-18px_rgba(40,32,20,.55)] transition hover:-translate-y-1 sm:p-5 ${TILE[i]}`}>
              <span aria-hidden className="absolute -right-6 -top-6 h-20 w-20 rounded-full bg-white/20" />
              <span className="flex min-h-10 items-center justify-between gap-2">
                <span className={`min-w-0 truncate text-[11px] font-bold uppercase tracking-[.14em] ${i === 0 ? "text-white/80" : "text-ink-soft"}`}>{s.label}</span>
                <span aria-hidden className="grid h-10 w-10 place-items-center rounded-2xl bg-white/70 shadow-sm empty:hidden"><AccountIcon name={s.icon} className="h-7 w-7" /></span>
              </span>
              <span className="grid gap-0.5">
                <span className="tnum truncate text-3xl font-bold">{s.value}</span>
                <span className={`truncate text-xs font-semibold ${i === 0 ? "text-white/80" : "text-ink-soft"}`}>{s.sub} →</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {(!user.birthday || !user.email) && (
        <Link href="/account/profile" className="flex items-center gap-3 rounded-3xl border-2 border-dashed border-grain-300 bg-grain-50 px-5 py-4 text-sm font-semibold text-grain-700 transition hover:bg-grain-100">
          <span className="min-w-0 flex-1">{!user.birthday ? t("account.dash.addBirthday", { points: settings.birthdayPoints }) : t("account.dash.addEmail")}</span><span aria-hidden>→</span>
        </Link>
      )}

      {/* Latest orders */}
      <section aria-labelledby="recent-h" className="grid gap-4">
        <div className="acct-head">
          <h2 id="recent-h" className="acct-h2"><AccountIcon name="orders" className="h-7 w-7" />{t("account.dash.recentOrders")}</h2>
          {orderCount > recent.length && <Link href="/account/orders" className="rounded-full bg-leaf-50 px-4 py-1.5 text-sm font-bold text-leaf-800 hover:bg-leaf-100">{t("account.dash.allOrders")} ({orderCount}) →</Link>}
        </div>
        {recent.length === 0 ? (
          <div className="acct-panel grid justify-items-start gap-3"><p className="text-ink-soft">{t("account.dash.noOrders")}</p><Link href="/c/all" className="btn-primary">{t("account.dash.startShopping")}</Link></div>
        ) : (
          <ul className="grid gap-4">
            {recent.map((o) => <OrderCard key={o.id} o={o} canCancel={!cancelBlock(o, settings.customerCancelOn === 1)} />)}
          </ul>
        )}
      </section>

      {buyAgain.length > 0 && (
        <section aria-labelledby="buy-again-h" className="acct-panel grid gap-3">
          <h2 id="buy-again-h" className="acct-h2"><AccountIcon name="buy-again" className="h-7 w-7" />{t("account.dash.buyAgain")}</h2>
          <BuyAgainRow items={buyAgain} />
        </section>
      )}

      {/* Addresses and settings */}
      <section aria-labelledby="settings-h" className="acct-cards grid gap-4">
        <h2 id="settings-h" className="acct-h2"><AccountIcon name="settings" className="h-7 w-7" />{t("account.dash.settings")}</h2>
        <div className="grid items-stretch gap-6 md:grid-cols-2">
          <div className="acct-panel grid gap-3">
            <div className="flex items-start justify-between gap-2">
              <h3 className="flex items-center gap-2 font-bold"><AccountIcon name="addresses" className="h-6 w-6" />{t("account.dash.savedAddresses")}</h3>
              <Link href="/account/addresses" className="shrink-0 rounded-full bg-leaf-50 px-3 py-1 text-sm font-bold text-leaf-800 hover:bg-leaf-100">{t("account.dash.manage")}</Link>
            </div>
            {addresses.length === 0 && <p className="text-sm text-ink-soft">{t("account.dash.noAddresses")}</p>}
            {addresses.map((a) => (
              <p key={a.id} className="break-words rounded-2xl bg-[#faf7f0] p-3 text-sm"><b>{a.name}</b><br /><span className="text-ink-soft">{a.line1}, {a.city}, {a.state} {a.pincode}</span></p>
            ))}
          </div>
          <div className="acct-panel grid gap-3">
            <form action={setReminders} className="flex items-center justify-between gap-2 text-sm">
              <input type="hidden" name="on" value={user.marketingOptOut ? "1" : "0"} />
              <span>{rich(t("account.dash.reminders"), { state: <b>{user.marketingOptOut ? t("account.dash.off") : t("account.dash.on")}</b> })}</span>
              <button className="shrink-0 rounded-full bg-leaf-50 px-3 py-1 font-bold text-leaf-800 hover:bg-leaf-100">{user.marketingOptOut ? t("account.dash.turnOn") : t("account.dash.turnOff")}</button>
            </form>
            <PushOptIn signedIn />
            <Link href="/account/privacy" className="flex items-center justify-between gap-2 border-t border-line pt-3 hover:text-leaf-700">
              <span className="min-w-0"><b className="block text-sm">{t("privacy.linkFromAccount")}</b><span className="text-xs text-ink-soft">{pendingDeletion ? t("privacy.pendingTitle", { date: formatDate(pendingDeletion.scheduledFor ?? new Date(), locale) }) : t("privacy.linkFromAccountSub")}</span></span><span aria-hidden>→</span>
            </Link>
            <form action="/api/auth/logout" method="post" className="border-t border-line pt-3 lg:hidden"><button className="text-sm font-bold text-red-700">{t("account.dash.logOut")}</button></form>
          </div>
          <StockAlertsCard phone={user.phone} />
        </div>
      </section>
    </>
  );
}
