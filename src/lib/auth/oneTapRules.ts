/**
 * One-tap checkout rules (pure; tested in oneTap.test.ts).
 *
 * A signed-in customer with a saved address can buy with one tap: the order goes to their default
 * address (else their first saved one), paid the way they paid last time when that's still allowed
 * (cash on delivery only if it's allowed for the pincode and order and needs no advance), otherwise online.
 * No coupon, points, wallet or gift options: those stay on the full checkout page ("Change").
 */

export type OneTapReason = "off" | "login" | "blocked" | "business" | "no_address" | "not_serviceable" | "local_slot";
export type OneTapMethod = "ONLINE" | "COD";

type Addr = { id: string; isDefault: boolean };

/** Default address first, otherwise the first saved one. */
export function pickAddress<T extends Addr>(addresses: T[]): T | null {
  return addresses.find((a) => a.isDefault) ?? addresses[0] ?? null;
}

/** Cash on delivery only when it was used last time and is still allowed for this order; otherwise online. */
export function pickMethod(lastMethod: string | null | undefined, cod: { pincode: boolean; order: boolean; blocked?: boolean; advanceRequired?: boolean }): OneTapMethod {
  if (lastMethod !== "COD") return "ONLINE";
  return cod.pincode && cod.order && !cod.blocked && !cod.advanceRequired ? "COD" : "ONLINE";
}

/** The customer agreed to this exact amount; anything else (price, shipping or offer changed) needs a fresh look. */
export const sameTotal = (expected: unknown, actual: number) => typeof expected === "number" && Number.isInteger(expected) && expected === actual;

/** "Priya · 12 Gandhi St, Chennai 600001" (street cut to fit). */
export function addressLine(a: { name: string; line1: string; city: string; pincode: string }, max = 28) {
  const street = a.line1.length > max ? `${a.line1.slice(0, max - 1).trimEnd()}…` : a.line1;
  return `${a.name} · ${street}, ${a.city} ${a.pincode}`;
}

/** Lines for one tap: whole numbers 1–50, at most 50 lines, same pack listed once. */
export function cleanLines(raw: unknown): { variantId: string; qty: number; bundleId?: string | null; bundleKey?: string | null }[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 50) return null;
  const out: { variantId: string; qty: number; bundleId?: string | null; bundleKey?: string | null }[] = [];
  for (const l of raw) {
    if (!l || typeof l !== "object") return null;
    const { variantId, qty, bundleId, bundleKey } = l as Record<string, unknown>;
    if (typeof variantId !== "string" || !/^[a-z0-9]{10,40}$/i.test(variantId)) return null;
    if (typeof qty !== "number" || !Number.isInteger(qty) || qty < 1 || qty > 50) return null;
    const box = typeof bundleKey === "string" && bundleKey.length <= 40 ? { bundleKey, bundleId: typeof bundleId === "string" && bundleId.length <= 40 ? bundleId : null } : {};
    if (!("bundleKey" in box) && out.some((o) => o.variantId === variantId && !o.bundleKey)) return null;
    out.push({ variantId, qty, ...box });
  }
  return out;
}
