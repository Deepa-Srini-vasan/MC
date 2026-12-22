import { cookies } from "next/headers";
import { GUEST_ORDERS_COOKIE, GUEST_ORDERS_MAX_AGE } from "@/lib/core/cookieList";
import { readSession } from "@/lib/auth/auth";

/**
 * Guest checkout (prepaid only): the browser that placed an order without logging in keeps its id in an
 * httpOnly cookie, so it can open the pay page and track the order. Order ids are long random cuids, so
 * the cookie can't be guessed or filled in for someone else's order. Logging in with the order's mobile
 * number shows the order in the account as usual.
 */
const MAX_ORDERS = 5;
const ID_RE = /^[a-z0-9]{20,40}$/;

export async function guestOrderIds(): Promise<string[]> {
  const raw = (await cookies()).get(GUEST_ORDERS_COOKIE)?.value ?? "";
  return raw.split(".").filter((x) => ID_RE.test(x)).slice(0, MAX_ORDERS);
}

/** Remembers an order placed by this browser as a guest (route handlers and server actions only). */
export async function rememberGuestOrder(orderId: string) {
  const ids = [orderId, ...(await guestOrderIds()).filter((x) => x !== orderId)].slice(0, MAX_ORDERS);
  (await cookies()).set(GUEST_ORDERS_COOKIE, ids.join("."), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: GUEST_ORDERS_MAX_AGE, path: "/",
  });
}

/**
 * Prisma `where` for "an order with this number that the visitor may see": their own when logged in,
 * or one this browser placed as a guest. null when neither applies.
 */
export async function ownOrderWhere(number: string): Promise<{ number: string; userId: string } | { number: string; id: { in: string[] } } | null> {
  const s = await readSession();
  if (s) return { number, userId: s.uid };
  const ids = await guestOrderIds();
  return ids.length ? { number, id: { in: ids } } : null;
}
