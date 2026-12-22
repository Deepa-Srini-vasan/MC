import type { ReactNode } from "react";
import { db } from "@/lib/core/db";
import { currentUser } from "@/lib/auth/auth";
import { pointsBalance } from "@/lib/marketing/loyalty";
import { getT } from "@/i18n/server";
import { AccountIcon, type AccountIconName } from "@/lib/content/accountIcons";
import { AccountSidebar, type AccountMenuItem } from "./AccountSidebar";

/**
 * Shared frame for every My account screen: the profile card and menu stay on the left (a swipeable tab row
 * on phones) and only the right-hand side changes, so orders, wishlist, addresses, subscriptions, profile and
 * privacy all open inside one account screen instead of separate pages.
 * Signed-out visitors (e.g. a guest looking at the wishlist) just get the page itself.
 */
export default async function AccountLayout({ children }: { children: ReactNode }) {
  const user = await currentUser();
  if (!user || user.role !== "CUSTOMER") return <div className="wrap py-8 sm:py-10">{children}</div>;

  const [t, orders, balance, addresses, subs] = await Promise.all([
    getT(),
    db.order.count({ where: { userId: user.id } }),
    pointsBalance(user.id),
    db.address.count({ where: { userId: user.id } }),
    db.subscription.count({ where: { userId: user.id, status: { not: "CANCELLED" } } }),
  ]);
  const tierName = t.dyn(`account.tier.names.${user.loyaltyTier}`, undefined, user.loyaltyTier.charAt(0) + user.loyaltyTier.slice(1).toLowerCase());
  const first = user.name?.trim().split(/\s+/)[0];
  const initial = (user.name?.trim()[0] ?? "★").toUpperCase();
  const icon = (name: AccountIconName) => <AccountIcon name={name} className="h-6 w-6 transition group-hover:scale-110" />;
  const menu: AccountMenuItem[] = [
    { href: "/account", icon: icon("profile"), label: t("account.meta.account"), note: "" },
    { href: "/account/orders", group: true, icon: icon("orders"), label: t("account.dash.myOrders"), note: orders ? String(orders) : "" },
    { href: "/account/rewards", icon: icon("rewards"), label: t("account.dash.rewards"), note: String(balance) },
    { href: "/account/wishlist", group: true, icon: icon("wishlist"), label: t("account.meta.wishlist"), note: "" },
    { href: "/account/addresses", icon: icon("addresses"), label: t("account.dash.savedAddresses"), note: addresses ? String(addresses) : "" },
    { href: "/account/subscriptions", icon: icon("subscriptions"), label: t("account.meta.subscriptions"), note: subs ? String(subs) : "" },
    { href: "/account/profile", group: true, icon: icon("profile"), label: t("account.dash.editProfile"), note: "" },
    { href: "/account/privacy", icon: icon("privacy"), label: t("privacy.linkFromAccount"), note: "" },
  ];
  const profile = (
    <>
      <div aria-hidden className="absolute inset-x-0 top-0 h-20 overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/world/bg-1200.webp" alt="" className="h-full w-full object-cover object-[60%_55%]" />
        <span className="absolute inset-0 bg-gradient-to-b from-leaf-900/10 to-leaf-900/40" />
      </div>
      <div className="relative flex items-end justify-between gap-3 pt-10">
        <a href="/account/profile#photo" aria-label={t("account.photo.title")} className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-full bg-gradient-to-br from-grain-300 to-grain-600 text-2xl font-bold text-ink ring-4 ring-white shadow-lg transition hover:scale-105">
          {user.avatarFile
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={`/api/account/avatar/${user.avatarFile}`} alt="" className="h-full w-full object-cover" />
            : <span aria-hidden>{initial}</span>}
        </a>
        <span className="mb-1 inline-flex items-center gap-1 rounded-full bg-grain-50 px-2.5 py-1 text-xs font-bold text-grain-700 ring-1 ring-grain-100">
          <AccountIcon name="tier" className="h-4 w-4" />{tierName}
        </span>
      </div>
      <p className="tnum order-last -mt-2 break-all text-sm text-ink-soft">+91 {user.phone}{user.email ? <><br />{user.email}</> : null}</p>
    </>
  );
  const logout = (
    <form action="/api/auth/logout" method="post" className="mt-1 border-t border-line pt-2">
      <button className="flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left text-sm font-semibold text-red-700 hover:bg-red-50"><span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center"><AccountIcon name="logout" className="h-6 w-6" /></span>{t("account.dash.logOut")}</button>
    </form>
  );
  return (
    <div className="wrap grid grid-cols-1 gap-6 py-8 sm:py-10 lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start">
      <AccountSidebar
        profile={profile}
        greeting={first ? t("account.dash.hello", { name: first }) : t("account.dash.helloGuest")}
        menu={menu}
        extra={logout}
        navLabel={t("account.backToAccount")}
      />
      <div className="grid min-w-0 grid-cols-1 gap-6">{children}</div>
    </div>
  );
}
