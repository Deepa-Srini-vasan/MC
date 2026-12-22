import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Icons for the My account page, one per kind of content. The pictures come from the client
 * (millet-world style; list and prompts in docs/art-prompts/image-prompts.md) and live in
 * public/brand/icons/account/<name>.webp. Until a file is there, the spot keeps the icon it had
 * before (the fallback) or shows nothing.
 */
const DIR = "/brand/icons/account";
const FALLBACK: Record<string, string | null> = {
  // menu
  orders: "/brand/icons/ui-box.webp",
  rewards: "/brand/icons/badge-crown.webp",
  wishlist: "/brand/icons/ui-heart.webp",
  addresses: "/brand/icons/ui-home.webp",
  subscriptions: "/brand/icons/all.webp",
  profile: "/brand/icons/ui-account.webp",
  privacy: null,
  logout: null,
  // quick numbers
  "stat-orders": null,
  "stat-points": null,
  "stat-tier": "/brand/icons/badge-crown.webp",
  "stat-subs": null,
  // cards
  points: null,
  tier: "/brand/icons/badge-crown.webp",
  wallet: null,
  refer: null,
  "buy-again": null,
  returns: null,
  settings: null,
  "stock-alerts": null,
  // each order, by where it is
  "order-waiting": "/brand/icons/ui-box.webp",
  "order-confirmed": "/brand/icons/ui-box.webp",
  "order-shipped": "/brand/icons/ui-box.webp",
  "order-delivered": "/brand/icons/ui-box.webp",
  "order-cancelled": "/brand/icons/ui-box.webp",
  "order-returned": "/brand/icons/ui-box.webp",
};
export type AccountIconName = keyof typeof FALLBACK;

const known = new Map<string, boolean>();
function has(src: string) {
  // Checked once per file while the server runs; restart picks up newly added files.
  if (!known.has(src) || process.env.NODE_ENV !== "production") known.set(src, existsSync(path.join(process.cwd(), "public", src)));
  return known.get(src)!;
}

export function accountIcon(name: AccountIconName): string | null {
  const own = `${DIR}/${name}.webp`;
  return has(own) ? own : FALLBACK[name];
}

/** Which order icon to use for an order status. */
export function orderIconName(status: string): AccountIconName {
  if (status === "PENDING_PAYMENT" || status === "COD_CONFIRM") return "order-waiting";
  if (status === "CONFIRMED" || status === "PACKED") return "order-confirmed";
  if (status === "SHIPPED") return "order-shipped";
  if (status === "DELIVERED") return "order-delivered";
  if (status === "CANCELLED") return "order-cancelled";
  return "order-returned"; // RTO, RETURN_REQUESTED, REFUNDED
}

/** The icon as an <img>, or nothing when there is no picture for it yet. */
export function AccountIcon({ name, className = "h-6 w-6" }: { name: AccountIconName; className?: string }) {
  const src = accountIcon(name);
  if (!src) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" aria-hidden className={`shrink-0 object-contain ${className}`} />;
}
