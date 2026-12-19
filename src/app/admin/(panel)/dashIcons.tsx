/**
 * 3D icons for the admin side menu and dashboard: client artwork cut from
 * design/world-originals/Nutri Foodzee Dashboard Icon Set.png into public/brand/admin/icons/<name>.webp.
 * Anything not listed keeps its plain line icon.
 */
const DIR = "/brand/admin/icons";

/** Side menu: page address → icon. */
export const NAV_ART: Record<string, string> = {
  "/admin": "analytics",
  "/admin/reports": "growth",
  "/admin/payments": "payments",
  "/admin/accounting": "reports",
  "/admin/books": "sales",
  "/admin/books/vouchers": "reports",
  "/admin/books/reports/profit-loss": "growth",
  "/admin/orders": "orders",
  "/admin/pack": "packed",
  "/admin/shipments": "shipping",
  "/admin/local-deliveries": "location",
  "/admin/returns": "returns",
  "/admin/cod-risk": "security",
  "/admin/products": "products",
  "/admin/inventory": "packed",
  "/admin/stock-alerts": "todo",
  "/admin/purchase-orders": "shipping",
  "/admin/customers": "customers",
  "/admin/subscriptions": "sync",
  "/admin/customers/privacy": "security",
  "/admin/shipping": "shipping",
  "/admin/local-delivery": "location",
  "/admin/settings": "settings",
  "/admin/activity": "todo",
  "/admin/reviews": "reviews",
};

/** Dashboard "to do" rows: alert key → icon. */
export const ALERT_ART: Record<string, string> = {
  duplicates: "orders",
  cod: "cod-confirm",
  pack: "ready-pack",
  ndr: "shipping",
  returns: "returns",
  nutrition: "nutrition-missing",
  grievance: "security",
  reviews: "reviews",
  b2b: "b2b-apply",
  quotes: "quotes",
};

export const artSrc = (name: string) => `${DIR}/${name}.webp`;

export function Art3D({ name, className = "h-6 w-6" }: { name: string; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={artSrc(name)} alt="" aria-hidden className={`shrink-0 object-contain ${className}`} />;
}
