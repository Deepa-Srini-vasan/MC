import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { visibleProductWhere } from "@/lib/catalog";
import { currentUser } from "@/lib/auth";
import { rupees } from "@/lib/money";
import { ORDER_STATUS_LABEL } from "@/lib/orders";
import { cancelBlock } from "@/lib/orderSelfServiceRules";
import { ensureReferralCode, expirePoints, pointsBalance, pointsExpiringSoon } from "@/lib/loyalty";
import { getSettings } from "@/lib/settings";
import { CopyButton } from "./CopyButton";
import { setReminders } from "./actions";
import { RETURN_STATUS_LABEL, RETURN_TYPE_LABEL } from "@/lib/returns";
import { ReorderButton } from "../order/[number]/ReorderButton";
import { BuyAgainRow, type BuyAgainItem } from "./BuyAgainRow";
import { TierCard } from "./TierCard";
import { tierEarnPct } from "@/lib/loyaltyTiers";
import { StockAlertsCard } from "./StockAlertsCard";
import { PushOptIn } from "@/components/pwa/PushOptIn";
import { WalletCard } from "./WalletCard";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";
import { localizeProducts } from "@/lib/translate";
import { rich } from "./rich";
import { AccountIcon, orderIconName, type AccountIconName } from "@/lib/accountIcons";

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

export default async function AccountPage() {
  const user = await currentUser();
  if (!user) redirect("/login?next=/account");
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  await expirePoints(user.id);
  const [balance, expiring, history, referralCode, settings, activeSubs, referred] = await Promise.all([
    pointsBalance(user.id),
    pointsExpiringSoon(user.id),
    db.loyaltyEntry.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 8 }),
    ensureReferralCode(user.id),
    getSettings(),
    db.subscription.count({ where: { userId: user.id, status: { not: "CANCELLED" } } }),
    db.user.count({ where: { referredById: user.id } }),
  ]);
  const pendingDeletion = await db.dataRequest.findFirst({ where: { userId: user.id, type: "DELETION", status: "SCHEDULED" }, select: { scheduledFor: true } });
  const shareText = t("account.dash.shareText", { code: referralCode, amount: settings.referralFriendDiscountPaise / 100, url: process.env.SITE_URL || "https://milletsclub.in" });
  const returns = await db.returnRequest.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 10, include: { order: { select: { number: true } } } });
  const [orders, addresses, buyAgain, legacyOrders] = await Promise.all([
    db.order.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, include: { items: { select: { productName: true, qty: true } } } }),
    db.address.findMany({ where: { userId: user.id } }),
    mostOrdered(user.id),
    db.legacyOrder.findMany({ where: { userId: user.id }, orderBy: { placedAt: "desc" }, take: 50 }),
  ]);
  const tierPct = tierEarnPct(user.loyaltyTier, settings);
  const earnPct = Math.round((settings.loyaltyEarnPct * tierPct) / 10) / 10;
  const tierName = t.dyn(`account.tier.names.${user.loyaltyTier}`, undefined, user.loyaltyTier.charAt(0) + user.loyaltyTier.slice(1).toLowerCase());
  const first = user.name?.trim().split(/\s+/)[0];
  const initial = (user.name?.trim()[0] ?? "★").toUpperCase();
  const stats = [
    { label: t("account.dash.statOrders"), value: String(orders.length), icon: "stat-orders" as AccountIconName },
    { label: t("account.dash.points"), value: String(balance), icon: "stat-points" as AccountIconName },
    { label: t("account.dash.statTier"), value: tierName, icon: "stat-tier" as AccountIconName },
    { label: t("account.dash.statSubs"), value: String(activeSubs), icon: "stat-subs" as AccountIconName },
  ];
  const panel = "rounded-[22px] bg-white p-5 shadow-[0_10px_22px_-14px_rgba(40,32,20,.35),0_2px_0_rgba(40,32,20,.05)]";
  // Side menu: in-page sections first, then the account's own pages.
  const menu = [
    { href: "#orders", icon: "orders" as AccountIconName, label: t("account.dash.myOrders"), note: orders.length ? String(orders.length) : "" },
    { href: "#rewards", icon: "rewards" as AccountIconName, label: t("account.dash.rewards"), note: String(balance) },
    { href: "/account/wishlist", icon: "wishlist" as AccountIconName, label: t("account.meta.wishlist"), note: "" },
    { href: "/account/addresses", icon: "addresses" as AccountIconName, label: t("account.dash.savedAddresses"), note: addresses.length ? String(addresses.length) : "" },
    { href: "/account/subscriptions", icon: "subscriptions" as AccountIconName, label: t("account.meta.subscriptions"), note: activeSubs ? String(activeSubs) : "" },
    { href: "/account/profile", icon: "profile" as AccountIconName, label: t("account.dash.editProfile"), note: "" },
  ];
  // Cards that come from other components use .card; give them the same soft look as the panels here.
  const cardLook = "[&_.card]:rounded-[22px] [&_.card]:border-0 [&_.card]:shadow-[0_10px_22px_-14px_rgba(40,32,20,.35),0_2px_0_rgba(40,32,20,.05)]";
  return (
    <div className="wrap grid grid-cols-1 gap-6 py-8 sm:py-10 lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start">
      {/* ---------- Left: profile card + menu (sticky on desktop) ---------- */}
      <aside className="grid min-w-0 grid-cols-1 gap-4 lg:sticky lg:top-28">
        <section className={`${panel} relative grid gap-3 overflow-hidden`}>
          <div aria-hidden className="absolute inset-x-0 top-0 h-14 bg-gradient-to-br from-leaf-800 to-leaf-600" />
          <div className="relative flex items-end gap-3 pt-4">
            <span aria-hidden className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-grain-500 text-2xl font-bold text-ink ring-4 ring-white shadow-lg">{initial}</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-grain-50 px-2.5 py-1 text-xs font-bold text-grain-700 ring-1 ring-grain-100">
              <AccountIcon name="tier" className="h-4 w-4" />{tierName}
            </span>
          </div>
          <div className="grid min-w-0 gap-0.5">
            <h1 className="break-words text-2xl font-bold">{first ? t("account.dash.hello", { name: first }) : t("account.dash.helloGuest")}</h1>
            <p className="tnum break-all text-sm text-ink-soft">+91 {user.phone}{user.email ? <><br />{user.email}</> : null}</p>
          </div>
        </section>

        <nav aria-label={t("account.backToAccount")} className={`${panel} !p-2`}>
          <ul className="grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-1">
            {menu.map((m) => (
              <li key={m.href} className="min-w-0">
                <Link href={m.href} className="group flex items-center gap-3 rounded-2xl px-3 py-2 text-sm font-semibold hover:bg-leaf-50">
                  <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#fdf6e9]">
                    <AccountIcon name={m.icon} className="h-6 w-6 transition group-hover:scale-110" />
                  </span>
                  <span className="min-w-0 flex-1 leading-tight">{m.label}</span>
                  {m.note && <span className="tnum hidden rounded-full bg-leaf-100 px-2 py-0.5 text-xs font-bold text-leaf-800 lg:inline">{m.note}</span>}
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-1 hidden gap-1 border-t border-line pt-2 lg:grid">
            <Link href="/account/privacy" className="flex items-center gap-2 rounded-2xl px-3 py-2 text-sm font-semibold text-ink-soft hover:bg-leaf-50 hover:text-ink"><AccountIcon name="privacy" className="h-5 w-5" />{t("privacy.linkFromAccount")}</Link>
            <form action="/api/auth/logout" method="post"><button className="flex w-full items-center gap-2 rounded-2xl px-3 py-2 text-left text-sm font-semibold text-red-700 hover:bg-red-50"><AccountIcon name="logout" className="h-5 w-5" />{t("account.dash.logOut")}</button></form>
          </div>
        </nav>
      </aside>

      {/* ---------- Right: everything else ---------- */}
      <div className="grid min-w-0 grid-cols-1 gap-6">
        {/* Quick numbers */}
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {stats.map((s, i) => (
            <div key={s.label} className={`${panel} !px-4 !py-4 ${i === 0 ? "!bg-gradient-to-br !from-leaf-800 !to-leaf-600 text-white" : ""}`}>
              <dt className={`text-xs font-semibold uppercase tracking-wide ${i === 0 ? "text-white/75" : "text-ink-soft"}`}>{s.label}</dt>
              <dd className="tnum mt-1 flex items-center gap-1.5 truncate text-2xl font-bold">
                <AccountIcon name={s.icon} className="h-7 w-7" />
                {s.value}
              </dd>
            </div>
          ))}
        </dl>

        {(!user.birthday || !user.email) && (
          <Link href="/account/profile" className="rounded-2xl bg-grain-50 px-4 py-3 text-sm font-semibold text-grain-700 ring-1 ring-grain-100 hover:bg-grain-100">
            {!user.birthday ? t("account.dash.addBirthday", { points: settings.birthdayPoints }) : t("account.dash.addEmail")}
          </Link>
        )}

        {/* Orders */}
        <section id="orders" className={`${panel} grid scroll-mt-28 gap-3`}>
          <h2 className="flex items-center gap-2 text-xl font-bold"><AccountIcon name="orders" className="h-7 w-7" />{t("account.dash.myOrders")}</h2>
          {orders.length === 0 && legacyOrders.length === 0 && (
            <div className="grid justify-items-start gap-3 py-2"><p className="text-ink-soft">{t("account.dash.noOrders")}</p><Link href="/c/all" className="btn-primary">{t("account.dash.startShopping")}</Link></div>
          )}
          <ul className="grid gap-3">
            {orders.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line p-4 transition hover:border-leaf-500 hover:bg-leaf-50/40">
                <Link href={`/order/${o.number}`} className="flex min-w-0 flex-1 basis-64 items-center gap-3">
                  <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#fdf6e9]">
                    <AccountIcon name={orderIconName(o.status)} className="h-7 w-7" />
                  </span>
                  <span className="grid min-w-0 gap-0.5">
                    <span className="flex flex-wrap items-center gap-2"><b>{o.number}</b><span className="pill bg-leaf-100 text-leaf-800">{t.dyn(`order.status.${o.status}`, undefined, ORDER_STATUS_LABEL[o.status] ?? o.status)}</span></span>
                    <span className="break-words text-xs text-ink-soft">{formatDate(o.createdAt, locale)} · {o.items.map((i) => `${i.productName} × ${i.qty}`).join(", ")}</span>
                  </span>
                </Link>
                <span className="flex flex-wrap items-center gap-2">
                  <span className="tnum mr-1 font-bold">{rupees(o.totalPaise)}</span>
                  <ReorderButton number={o.number} className="btn-ghost rounded-full px-3 py-1.5" />
                  {!cancelBlock(o, settings.customerCancelOn === 1) && <Link href={`/order/${o.number}/cancel`} className="btn-ghost rounded-full px-3 py-1.5 text-red-700">{t("order.page.cancelOrder")}</Link>}
                </span>
              </li>
            ))}
          </ul>
          {legacyOrders.length > 0 && (
            <details className="rounded-2xl border border-line p-4">
              <summary className="cursor-pointer font-semibold">{t("account.dash.oldOrders", { n: legacyOrders.length })}</summary>
              <ul className="mt-3 grid gap-2 text-sm">
                {legacyOrders.map((o) => (
                  <li key={o.id} className="flex flex-wrap justify-between gap-2 border-t border-line pt-2">
                    <span className="min-w-0"><b>{o.number}</b> <span className="text-xs text-ink-soft">· {formatDate(o.placedAt, locale)}{o.items ? ` · ${o.items}` : ""}</span></span>
                    <span className="tnum font-semibold">{rupees(o.totalPaise)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>

        {buyAgain.length > 0 && (
          <section aria-labelledby="buy-again-h" className={`${panel} grid gap-3`}>
            <h2 id="buy-again-h" className="flex items-center gap-2 text-xl font-bold"><AccountIcon name="buy-again" className="h-7 w-7" />{t("account.dash.buyAgain")}</h2>
            <BuyAgainRow items={buyAgain} />
          </section>
        )}

        {returns.length > 0 && (
          <section className={`${panel} grid gap-3`}>
            <h2 className="flex items-center gap-2 text-xl font-bold"><AccountIcon name="returns" className="h-7 w-7" />{t("account.dash.returnsTitle")}</h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              {returns.map((r) => (
                <li key={r.id}>
                  <Link href={`/order/${r.order.number}#returns`} className="flex h-full flex-wrap items-center justify-between gap-3 rounded-2xl border border-line p-4 hover:border-leaf-500">
                    <span className="grid min-w-0 gap-0.5">
                      <b>{r.number}</b>
                      <span className="text-xs text-ink-soft">{t("account.dash.returnMeta", { type: t.dyn(`order.returnType.${r.type}`, undefined, RETURN_TYPE_LABEL[r.type] ?? r.type), number: r.order.number, date: formatDate(r.createdAt, locale) })}</span>
                    </span>
                    <span className="pill bg-leaf-100 text-leaf-800">{t.dyn(`order.returnStatus.${r.status}`, undefined, RETURN_STATUS_LABEL[r.status] ?? r.status)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Rewards: tiles side by side, balanced in two columns */}
        <section id="rewards" aria-labelledby="rewards-h" className={`grid scroll-mt-28 gap-4 ${cardLook}`}>
          <h2 id="rewards-h" className="flex items-center gap-2 text-xl font-bold"><AccountIcon name="rewards" className="h-7 w-7" />{t("account.dash.rewards")}</h2>
          <div className="columns-1 gap-4 md:columns-2 [&>*]:mb-4 [&>*]:break-inside-avoid">
            <div className={`${panel} grid gap-2 bg-gradient-to-br from-grain-50 to-white`}>
              <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-ink-soft"><AccountIcon name="points" className="h-6 w-6" />{t("account.dash.points")}</span>
              <span className="tnum text-4xl font-bold text-leaf-800">{balance}</span>
              <span className="text-sm text-ink-soft">{t("account.dash.pointsWorth", { balance, pct: settings.loyaltyMaxRedeemPct })}</span>
              {expiring.points > 0 && <span className="text-xs font-semibold text-grain-700">{t("account.dash.pointsExpire", { points: expiring.points, date: expiring.from ? formatDate(expiring.from, locale) : "" })}</span>}
              <span className="text-xs text-ink-faint">{tierPct > 100 ? t("account.dash.earnTier", { pct: earnPct, mult: tierPct / 100, tier: tierName }) : t("account.dash.earn", { pct: earnPct })}</span>
              {history.length > 0 && (
                <ul className="mt-1 grid gap-1 border-t border-line pt-2 text-xs">
                  {history.map((h) => (
                    <li key={h.id} className="flex justify-between gap-2"><span className="text-ink-soft">{h.note ?? h.type}</span><span className={`tnum font-semibold ${h.points < 0 ? "text-ink-soft" : "text-leaf-700"}`}>{h.points > 0 ? "+" : ""}{h.points}</span></li>
                  ))}
                </ul>
              )}
            </div>
            <TierCard userId={user.id} />
            <WalletCard userId={user.id} />
            <div className={`${panel} grid gap-2`}>
              <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-ink-soft"><AccountIcon name="refer" className="h-6 w-6" />{t("account.dash.refer")}</span>
              <p className="text-sm">{rich(t("account.dash.referText"), {
                off: <b>{t("account.dash.referOff", { amount: settings.referralFriendDiscountPaise / 100 })}</b>,
                points: <b>{t("account.dash.referPoints", { count: settings.referrerRewardPoints })}</b>,
              })}</p>
              <div className="flex flex-wrap items-center gap-2"><span className="rounded-lg border border-dashed border-leaf-500 bg-leaf-50 px-3 py-1.5 font-mono font-bold tracking-wider">{referralCode}</span><CopyButton text={shareText} /></div>
              {referred > 0 && <span className="text-xs text-ink-soft">{t("account.dash.friendsJoined", { count: referred })}</span>}
            </div>
          </div>
        </section>

        {/* Addresses, alerts and settings */}
        <section id="settings" aria-labelledby="settings-h" className={`grid scroll-mt-28 gap-4 ${cardLook}`}>
          <h2 id="settings-h" className="flex items-center gap-2 text-xl font-bold"><AccountIcon name="settings" className="h-7 w-7" />{t("account.dash.settings")}</h2>
          <div className="columns-1 gap-4 md:columns-2 [&>*]:mb-4 [&>*]:break-inside-avoid">
            <div className={`${panel} grid gap-3`}>
              <div className="flex items-start justify-between gap-2">
                <h3 className="flex items-center gap-2 font-bold"><AccountIcon name="addresses" className="h-6 w-6" />{t("account.dash.savedAddresses")}</h3>
                <Link href="/account/addresses" className="shrink-0 text-sm font-bold text-leaf-700 underline">{t("account.dash.manage")}</Link>
              </div>
              {addresses.length === 0 && <p className="text-sm text-ink-soft">{t("account.dash.noAddresses")}</p>}
              {addresses.map((a) => (
                <p key={a.id} className="break-words text-sm"><b>{a.name}</b><br /><span className="text-ink-soft">{a.line1}, {a.city}, {a.state} {a.pincode}</span></p>
              ))}
            </div>
            <div className={`${panel} grid gap-3`}>
              <form action={setReminders} className="flex items-center justify-between gap-2 text-sm">
                <input type="hidden" name="on" value={user.marketingOptOut ? "1" : "0"} />
                <span>{rich(t("account.dash.reminders"), { state: <b>{user.marketingOptOut ? t("account.dash.off") : t("account.dash.on")}</b> })}</span>
                <button className="shrink-0 text-leaf-700 underline">{user.marketingOptOut ? t("account.dash.turnOn") : t("account.dash.turnOff")}</button>
              </form>
              <PushOptIn signedIn />
              <Link href="/account/subscriptions" className="flex items-center justify-between gap-2 border-t border-line pt-3 hover:text-leaf-700">
                <span className="min-w-0"><b className="block text-sm">{t("account.meta.subscriptions")}</b><span className="text-xs text-ink-soft">{activeSubs ? t("account.dash.subsActive", { count: activeSubs }) : t("account.dash.subsPitch")}</span></span><span aria-hidden>→</span>
              </Link>
              <Link href="/account/privacy" className="flex items-center justify-between gap-2 border-t border-line pt-3 hover:text-leaf-700">
                <span className="min-w-0"><b className="block text-sm">{t("privacy.linkFromAccount")}</b><span className="text-xs text-ink-soft">{pendingDeletion ? t("privacy.pendingTitle", { date: formatDate(pendingDeletion.scheduledFor ?? new Date(), locale) }) : t("privacy.linkFromAccountSub")}</span></span><span aria-hidden>→</span>
              </Link>
              <form action="/api/auth/logout" method="post" className="border-t border-line pt-3 lg:hidden"><button className="text-sm font-bold text-red-700">{t("account.dash.logOut")}</button></form>
            </div>
            <StockAlertsCard phone={user.phone} />
          </div>
        </section>
      </div>
    </div>
  );
}
