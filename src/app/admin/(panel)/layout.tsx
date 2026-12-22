import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser, isStaff, ROLE_ACCESS } from "@/lib/auth/auth";
import { Suspense } from "react";
import { AdminSidebar, type NavGroup } from "./AdminNav";
import { AdminTour } from "./AdminTour";
import { existsSync } from "node:fs";
import path from "node:path";
import { TopBar } from "./TopBar";
import { PageFrame } from "./PageFrame";
import { adminAlerts } from "./alerts";
import { Icon } from "./icons";
import { ADMIN_ART, Art } from "./Art";
import Image from "next/image";
import { initialsOf } from "@/lib/auth/profile";

export const metadata: Metadata = { title: { default: "Admin", template: "%s · Admin" }, robots: { index: false } };
export const dynamic = "force-dynamic";

type Area = { key: string; href: string; label: string; icon: string };

/** The admin menu, grouped. `key` is the access area a role needs (see ROLE_ACCESS). */
const GROUPS: { title: string; items: Area[] }[] = [
  {
    title: "",
    items: [
      { key: "dashboard", href: "/admin", label: "Overview", icon: "home" },
      { key: "reports", href: "/admin/reports", label: "Reports", icon: "chart" },
      { key: "reports", href: "/admin/payments", label: "Payments & profit", icon: "wallet" },
      { key: "reports", href: "/admin/accounting", label: "Credit notes & exports", icon: "list" },
    ],
  },
  {
    title: "Accounts",
    items: [
      { key: "books", href: "/admin/books", label: "Accounts overview", icon: "wallet" },
      { key: "books", href: "/admin/books/vouchers", label: "Expenses & vouchers", icon: "list" },
      { key: "books", href: "/admin/books/bank", label: "Bank reconciliation", icon: "building" },
      { key: "books", href: "/admin/books/reports/profit-loss", label: "P&L, balance sheet…", icon: "chart" },
      { key: "books", href: "/admin/books/accounts", label: "Chart of accounts", icon: "layers" },
    ],
  },
  {
    title: "Orders",
    items: [
      { key: "orders", href: "/admin/orders", label: "Orders", icon: "bag" },
      { key: "orders", href: "/admin/pack", label: "Pack orders (scan)", icon: "scan" },
      { key: "orders", href: "/admin/shipments", label: "Shipments & NDR", icon: "truck" },
      { key: "delivery", href: "/admin/local-deliveries", label: "Local deliveries", icon: "pin" },
      { key: "orders", href: "/admin/returns", label: "Returns & exchanges", icon: "undo" },
      { key: "orders", href: "/admin/cod-risk", label: "COD risk", icon: "shield" },
    ],
  },
  {
    title: "Catalogue",
    items: [
      { key: "products", href: "/admin/products", label: "Products", icon: "box" },
      { key: "products", href: "/admin/categories", label: "Categories", icon: "layers" },
      { key: "products", href: "/admin/attributes", label: "Product attributes", icon: "list" },
      { key: "products", href: "/admin/media", label: "Media library", icon: "layers" },
      { key: "products", href: "/admin/feeds", label: "Shopping feed", icon: "layers" },
      { key: "inventory", href: "/admin/inventory", label: "Inventory & batches", icon: "list" },
      { key: "inventory", href: "/admin/stock-alerts", label: "Back-in-stock requests", icon: "bell" },
      { key: "inventory", href: "/admin/warehouses", label: "Warehouses & transfers", icon: "building" },
      { key: "inventory", href: "/admin/packaging", label: "Packaging", icon: "box" },
      { key: "products", href: "/admin/import", label: "Import from CSV", icon: "layers" },
      { key: "inventory", href: "/admin/production", label: "Production planning", icon: "chart" },
      { key: "inventory", href: "/admin/purchase-orders", label: "Purchase orders", icon: "truck" },
      { key: "inventory", href: "/admin/suppliers", label: "Suppliers", icon: "building" },
      { key: "coupons", href: "/admin/coupons", label: "Coupons", icon: "ticket" },
      { key: "coupons", href: "/admin/offers", label: "Automatic offers", icon: "gift" },
      { key: "products", href: "/admin/bundles", label: "Build-a-box", icon: "box" },
      { key: "products", href: "/admin/translations", label: "Translations (தமிழ் / हिन्दी)", icon: "chat" },
    ],
  },
  {
    title: "Customers",
    items: [
      { key: "customers", href: "/admin/customers", label: "Customers", icon: "users" },
      { key: "customers", href: "/admin/push", label: "Push notifications", icon: "bell" },
      { key: "customers", href: "/admin/chats", label: "Support tickets", icon: "chat" },
      { key: "customers", href: "/admin/loyalty", label: "Loyalty tiers", icon: "crown" },
      { key: "customers", href: "/admin/gift-cards", label: "Gift cards & wallet", icon: "gift" },
      { key: "subscriptions", href: "/admin/subscriptions", label: "Subscriptions", icon: "repeat" },
      { key: "customers", href: "/admin/carts", label: "Abandoned carts", icon: "cart" },
      { key: "reviews", href: "/admin/reviews", label: "Reviews", icon: "star" },
      { key: "reviews", href: "/admin/questions", label: "Product questions", icon: "help" },
      { key: "products", href: "/admin/articles", label: "Recipes & blog", icon: "list" },
      { key: "customers", href: "/admin/campaigns", label: "Broadcasts", icon: "megaphone" },
      { key: "customers", href: "/admin/affiliates", label: "Affiliates", icon: "star" },
      { key: "customers", href: "/admin/emails", label: "Email templates", icon: "bell" },
      { key: "customers", href: "/admin/messages", label: "Message templates", icon: "chat" },
      { key: "customers", href: "/admin/notifications", label: "Messages sent", icon: "chat" },
      { key: "customers", href: "/admin/customers/privacy", label: "Privacy requests", icon: "shield" },
      { key: "b2b", href: "/admin/b2b", label: "Business (B2B)", icon: "building" },
    ],
  },
  {
    title: "Store",
    items: [
      { key: "settings", href: "/admin/shipping", label: "Shipping & pincodes", icon: "pin" },
      { key: "settings", href: "/admin/local-delivery", label: "Local delivery", icon: "clock" },
      { key: "settings", href: "/admin/home-page", label: "Home page builder", icon: "home" },
      { key: "settings", href: "/admin/landing-pages", label: "Landing pages", icon: "layers" },
      { key: "settings", href: "/admin/content", label: "Store info & banner", icon: "megaphone" },
      { key: "settings", href: "/admin/faq", label: "Store FAQ", icon: "help" },
      { key: "settings", href: "/admin/redirects", label: "Redirects (old URLs)", icon: "layers" },
      { key: "settings", href: "/admin/settings", label: "Settings", icon: "gear" },
      { key: "settings", href: "/admin/developers", label: "Developers & API", icon: "key" },
      { key: "users", href: "/admin/updates", label: "Software updates", icon: "up" },
      { key: "users", href: "/admin/users", label: "Staff & roles", icon: "key" },
      { key: "users", href: "/admin/activity", label: "Activity log", icon: "clock" },
      { key: "account", href: "/admin/account", label: "My account", icon: "user" },
    ],
  },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user || !isStaff(user.role)) redirect("/admin/login");
  // Before choosing their own password, temporary-password staff only see My account.
  const allowedArea = (key: string) => (user.mustChangePassword ? key === "account" : key === "account" || (ROLE_ACCESS[user.role]?.includes(key) ?? false));
  const groups: NavGroup[] = GROUPS.map((g) => ({ title: g.title, items: g.items.filter((i) => allowedArea(i.key)).map(({ href, label, icon }) => ({ href, label, icon })) })).filter((g) => g.items.length);
  const alerts = user.mustChangePassword ? [] : await adminAlerts(user.role);
  const canSearch = !user.mustChangePassword && ["orders", "customers", "products"].some((a) => ROLE_ACCESS[user.role]?.includes(a));
  const avatarUrl = user.avatarFile ? `/api/admin/avatar/${user.avatarFile}` : null;

  const brand = (
    <Link href="/admin" aria-label="Nutri Foodzee admin home" className="flex items-center">
      {/* Logo only, on a white badge so it reads on the dark green sidebar. */}
      <span className="grid h-[42px] shrink-0 place-items-center rounded-lg bg-white px-1.5 ring-2 ring-[#f6c445]">
        <Image src="/brand/nutri-foodzee-logo.webp" alt="" width={150} height={58} className="h-8 w-auto" priority />
      </span>
    </Link>
  );

  const footer = (
    <div className="grid gap-1">
      {!user.mustChangePassword && (
        <Link href="/admin?tour=1" data-tour="tour-button" title="Take a tour" className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-bold text-white/85 hover:bg-white/10 hover:text-white">
          <Icon name="help" className="h-[18px] w-[18px] shrink-0" /> <span className="side-label">Take a tour</span>
        </Link>
      )}
      <Link href="/" target="_blank" title="View store" className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-bold text-white/85 hover:bg-white/10 hover:text-white">
        <Icon name="external" className="h-[18px] w-[18px] shrink-0" /> <span className="side-label">View store</span>
      </Link>
      <form action="/api/auth/logout" method="post">
        <button title="Log out" className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-bold text-white/85 hover:bg-white/10 hover:text-white">
          <Icon name="logout" className="h-[18px] w-[18px] shrink-0" /> <span className="side-label">Log out</span>
        </button>
      </form>
      <Art src={ADMIN_ART.sidebar} className="side-art -mx-5 -mb-6 mt-2 w-[calc(100%+2.5rem)]" />
    </div>
  );

  const avatar = { url: avatarUrl, initials: initialsOf(user.name ?? user.phone), name: user.name ?? user.phone, role: user.jobTitle ?? user.role.charAt(0) + user.role.slice(1).toLowerCase() };

  return (
    <div className="theme-admin min-h-screen lg:flex">
      <AdminSidebar groups={groups} brand={brand} footer={footer} />
      <div className="min-w-0 flex-1">
        <TopBar alerts={alerts} avatar={avatar} canSearch={canSearch} bellIcon={existsSync(path.join(process.cwd(), "public/brand/icons/ui-bell.webp")) ? "/brand/icons/ui-bell.webp" : null} />
        <main className="min-w-0 px-4 pb-10 pt-2 sm:px-8">
          <PageFrame banner={existsSync(path.join(process.cwd(), "public", ADMIN_ART.banner)) ? ADMIN_ART.banner : null}>{children}</PageFrame>
        </main>
      </div>
      <Suspense>
        <AdminTour />
      </Suspense>
    </div>
  );
}
