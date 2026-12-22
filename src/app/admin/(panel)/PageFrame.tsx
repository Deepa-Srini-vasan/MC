"use client";

import { usePathname } from "next/navigation";
import { artSrc } from "./dashIcons";

/**
 * Gives every admin page the dashboard's look: the valley banner faded behind the page title and
 * the matching 3D icon in front of it (see .page-frame / .page-title in globals.css).
 * The dashboard draws its own banner, and print pages stay plain.
 */
const PAGE_ICON: [string, string][] = [
  ["/admin/reports", "growth"],
  ["/admin/payments", "payments"],
  ["/admin/accounting", "reports"],
  ["/admin/books/vouchers", "reports"],
  ["/admin/books/reports", "growth"],
  ["/admin/books", "sales"],
  ["/admin/orders", "orders"],
  ["/admin/pack", "packed"],
  ["/admin/shipments", "shipping"],
  ["/admin/local-deliveries", "location"],
  ["/admin/returns", "returns"],
  ["/admin/cod-risk", "cod-confirm"],
  ["/admin/products/approvals", "todo"],
  ["/admin/products", "products"],
  ["/admin/categories", "products"],
  ["/admin/attributes", "products"],
  ["/admin/media", "products"],
  ["/admin/feeds", "analytics"],
  ["/admin/inventory", "packed"],
  ["/admin/stock-alerts", "todo"],
  ["/admin/warehouses", "ready-pack"],
  ["/admin/packaging", "ready-pack"],
  ["/admin/import", "sync"],
  ["/admin/production", "growth"],
  ["/admin/purchase-orders", "shipping"],
  ["/admin/suppliers", "b2b-apply"],
  ["/admin/coupons", "sales"],
  ["/admin/offers", "sales"],
  ["/admin/bundles", "products"],
  ["/admin/translations", "sync"],
  ["/admin/customers/privacy", "security"],
  ["/admin/customers", "customers"],
  ["/admin/push", "todo"],
  ["/admin/chats", "reviews"],
  ["/admin/loyalty", "reviews"],
  ["/admin/gift-cards", "payments"],
  ["/admin/subscriptions", "sync"],
  ["/admin/carts", "orders"],
  ["/admin/reviews", "reviews"],
  ["/admin/questions", "reviews"],
  ["/admin/articles", "reports"],
  ["/admin/campaigns", "growth"],
  ["/admin/affiliates", "customers"],
  ["/admin/emails", "todo"],
  ["/admin/messages", "todo"],
  ["/admin/notifications", "todo"],
  ["/admin/b2b/quotes", "quotes"],
  ["/admin/b2b", "b2b-apply"],
  ["/admin/shipping", "shipping"],
  ["/admin/local-delivery", "location"],
  ["/admin/home-page", "analytics"],
  ["/admin/landing-pages", "analytics"],
  ["/admin/content", "settings"],
  ["/admin/faq", "todo"],
  ["/admin/redirects", "sync"],
  ["/admin/settings", "settings"],
  ["/admin/developers", "security"],
  ["/admin/updates", "sync"],
  ["/admin/users", "security"],
  ["/admin/activity", "todo"],
  ["/admin/account", "security"],
  ["/admin/search", "analytics"],
];

const PLAIN = ["/admin/inventory/recall/report"];
/** Pages that draw their own cover art, so the faded title banner would double up. */
const OWN_COVER = ["/admin/account"];

export function PageFrame({ banner, children }: { banner: string | null; children: React.ReactNode }) {
  const path = usePathname() ?? "";
  if (path === "/admin" || PLAIN.some((p) => path.startsWith(p))) return <>{children}</>;
  const icon = PAGE_ICON.find(([p]) => path === p || path.startsWith(p + "/"))?.[1];
  return (
    <div className="page-frame" style={icon ? ({ "--page-icon": `url(${artSrc(icon)})` } as React.CSSProperties) : undefined} data-icon={icon ? "" : undefined}>
      {banner && !OWN_COVER.includes(path) && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={banner} alt="" aria-hidden className="page-banner" />
      )}
      <div className="relative">{children}</div>
    </div>
  );
}
