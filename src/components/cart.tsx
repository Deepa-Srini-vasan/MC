"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { track, toRupees } from "@/lib/marketing/analytics";
import { BUNDLE_ID_RE, BUNDLE_KEY_RE, newBundleKey } from "@/lib/catalog/bundleMath";

/**
 * A cart line. Loose packs: one line per variant. Packs in a build-your-own box also carry the box's
 * bundleId and bundleKey (one key per box), so a box stays grouped and the same pack can be both
 * loose and in a box. Old carts (variantId + qty only) load unchanged.
 */
export type CartLine = { variantId: string; qty: number; bundleId?: string; bundleKey?: string };

const isLoose = (l: CartLine) => !l.bundleKey;

/** Cleans lines read from storage or the server: drops junk, keeps box fields only when well-formed. */
function sanitize(raw: unknown): CartLine[] {
  if (!Array.isArray(raw)) return [];
  const out: CartLine[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const l = x as Record<string, unknown>;
    const qty = Math.min(50, Math.floor(Number(l.qty) || 0));
    if (typeof l.variantId !== "string" || qty <= 0) continue;
    const boxed = typeof l.bundleId === "string" && typeof l.bundleKey === "string" && BUNDLE_ID_RE.test(l.bundleId) && BUNDLE_KEY_RE.test(l.bundleKey);
    out.push(boxed ? { variantId: l.variantId, qty, bundleId: l.bundleId as string, bundleKey: l.bundleKey as string } : { variantId: l.variantId, qty });
  }
  return out;
}
/** Optional product details for the add_to_cart analytics event (no personal data). */
export type CartItemInfo = { name?: string; variantLabel?: string; pricePaise?: number };
/** Where an add came from, sent with the add_to_cart event: "fbt" (frequently bought together) or "upsell" (cart/checkout suggestion). */
export type AddSource = "fbt" | "upsell";

function trackAdd(lines: (CartLine & { info?: CartItemInfo })[], source?: AddSource) {
  const items = lines.filter((l) => l.qty > 0).map((l) => ({
    item_id: l.variantId,
    item_name: l.info?.name,
    item_variant: l.info?.variantLabel,
    price: l.info?.pricePaise != null ? toRupees(l.info.pricePaise) : undefined,
    quantity: l.qty,
  }));
  if (!items.length) return;
  const priced = items.every((i) => i.price != null);
  track("add_to_cart", { currency: "INR", items, ...(source ? { source } : {}), ...(priced ? { value: Math.round(items.reduce((s, i) => s + i.price! * i.quantity * 100, 0)) / 100 } : {}) });
}

type CartCtx = {
  lines: CartLine[];
  count: number;
  ready: boolean;
  open: boolean;
  setOpen: (o: boolean) => void;
  /** Adds a loose pack and opens the drawer (`opts.keepClosed` leaves it shut, e.g. at checkout). */
  add: (variantId: string, qty?: number, info?: CartItemInfo, opts?: { source?: AddSource; keepClosed?: boolean }) => void;
  setQty: (variantId: string, qty: number) => void;
  /** Swap a loose pack for another size of the same product (quantities merge if that size is already in the cart). */
  changeSize: (fromVariantId: string, toVariantId: string) => void;
  remove: (variantId: string) => void;
  clear: () => void;
  replace: (lines: CartLine[]) => void;
  /** Adds several lines at once (e.g. "Buy again") and opens the drawer, optionally with a note shown at the top. */
  addMany: (lines: (CartLine & { info?: CartItemInfo })[], notice?: string | null, opts?: { source?: AddSource }) => void;
  /** A one-off note for the cart drawer, e.g. which items couldn't be re-added. Cleared when the drawer closes. */
  notice: string | null;
  /**
   * Adds a build-your-own box (fresh bundleKey) and opens the drawer. With `replaceKey`, the box with
   * that key is swapped for the new selection in place (editing a box). Returns the box's key.
   */
  addBox: (bundleId: string, items: (CartLine & { info?: CartItemInfo })[], replaceKey?: string | null) => string;
  /** Removes every pack of one box. */
  removeBox: (bundleKey: string) => void;
};

const Ctx = createContext<CartCtx | null>(null);
const KEY = "nfz_cart_v1";

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [ready, setReady] = useState(false);
  const [open, setOpenState] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const setOpen = useCallback((o: boolean) => {
    setOpenState(o);
    if (!o) setNotice(null);
  }, []);

  // Server sync for logged-in customers (cross-device cart + cart-recovery reminders).
  const syncOn = useRef(false);
  const pullFromServer = useCallback(async () => {
    try {
      const r = await fetch("/api/cart/sync").then((x) => x.json());
      const got = sanitize(r.lines);
      if (got.length) setLines(got);
    } catch {}
  }, []);

  useEffect(() => {
    let local: CartLine[] = [];
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) local = sanitize(JSON.parse(raw));
    } catch {}
    setLines(local);
    setReady(true);
    // Only pull the saved cart when this device's cart is empty, so we never overwrite it.
    (local.length ? Promise.resolve() : pullFromServer()).finally(() => { syncOn.current = true; });
  }, [pullFromServer]);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(lines));
    } catch {}
    if (!syncOn.current) return;
    const t = setTimeout(() => {
      fetch("/api/cart/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lines }) }).catch(() => {});
    }, 1500);
    return () => clearTimeout(t);
  }, [lines, ready]);

  // After logging in: keep this device's cart if it has items, otherwise bring back the saved one.
  useEffect(() => {
    const onLogin = () => {
      setLines((current) => {
        if (current.length) {
          fetch("/api/cart/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lines: current }) }).catch(() => {});
        } else {
          pullFromServer();
        }
        return current;
      });
    };
    window.addEventListener("nfz:login", onLogin);
    return () => window.removeEventListener("nfz:login", onLogin);
  }, [pullFromServer]);

  const add = useCallback((variantId: string, qty = 1, info?: CartItemInfo, opts?: { source?: AddSource; keepClosed?: boolean }) => {
    trackAdd([{ variantId, qty, info }], opts?.source);
    setLines((ls) => {
      const found = ls.find((l) => isLoose(l) && l.variantId === variantId);
      if (found) return ls.map((l) => (l === found ? { ...l, qty: Math.min(50, l.qty + qty) } : l));
      return [...ls, { variantId, qty }];
    });
    if (!opts?.keepClosed) setOpen(true);
  }, [setOpen]);
  const setQty = useCallback((variantId: string, qty: number) => {
    // Loose packs only: packs in a box are changed through the box builder.
    setLines((ls) => (qty <= 0 ? ls.filter((l) => !(isLoose(l) && l.variantId === variantId)) : ls.map((l) => (isLoose(l) && l.variantId === variantId ? { ...l, qty: Math.min(50, qty) } : l))));
  }, []);
  const changeSize = useCallback((from: string, to: string) => {
    if (from === to) return;
    setLines((ls) => {
      const old = ls.find((l) => isLoose(l) && l.variantId === from);
      if (!old) return ls;
      const there = ls.find((l) => isLoose(l) && l.variantId === to);
      if (there) return ls.filter((l) => l !== old).map((l) => (l === there ? { ...l, qty: Math.min(50, l.qty + old.qty) } : l));
      return ls.map((l) => (l === old ? { ...l, variantId: to } : l));
    });
  }, []);
  const remove = useCallback((variantId: string) => setLines((ls) => ls.filter((l) => !(isLoose(l) && l.variantId === variantId))), []);
  const clear = useCallback(() => setLines([]), []);
  const replace = useCallback((next: CartLine[]) => setLines(sanitize(next)), []);
  const addMany = useCallback((add: (CartLine & { info?: CartItemInfo })[], note?: string | null, opts?: { source?: AddSource }) => {
    trackAdd(add.map((a) => ({ variantId: a.variantId, qty: Math.floor(a.qty), info: a.info })), opts?.source);
    setLines((ls) => {
      const out = ls.map((l) => ({ ...l }));
      for (const a of add) {
        const q = Math.floor(a.qty);
        if (!a.variantId || q <= 0) continue;
        const found = out.find((l) => isLoose(l) && l.variantId === a.variantId);
        if (found) found.qty = Math.min(50, found.qty + q);
        else out.push({ variantId: a.variantId, qty: Math.min(50, q) });
      }
      return out;
    });
    setOpenState(true);
    setNotice(note ?? null);
  }, []);

  const addBox = useCallback((bundleId: string, items: (CartLine & { info?: CartItemInfo })[], replaceKey?: string | null) => {
    const bundleKey = newBundleKey();
    const box = items.filter((i) => i.qty > 0).map((i) => ({ variantId: i.variantId, qty: Math.min(50, Math.floor(i.qty)), bundleId, bundleKey }));
    if (!replaceKey) trackAdd(items);
    setLines((ls) => {
      const at = replaceKey ? ls.findIndex((l) => l.bundleKey === replaceKey) : -1;
      const rest = replaceKey ? ls.filter((l) => l.bundleKey !== replaceKey) : ls;
      if (at < 0) return [...rest, ...box];
      const before = ls.slice(0, at).filter((l) => l.bundleKey !== replaceKey).length;
      return [...rest.slice(0, before), ...box, ...rest.slice(before)];
    });
    setOpenState(true);
    setNotice(null);
    return bundleKey;
  }, []);
  const removeBox = useCallback((bundleKey: string) => setLines((ls) => ls.filter((l) => l.bundleKey !== bundleKey)), []);

  const value = useMemo(
    () => ({ lines, count: lines.reduce((s, l) => s + l.qty, 0), ready, open, setOpen, add, setQty, changeSize, remove, clear, replace, addMany, notice, addBox, removeBox }),
    [lines, ready, open, setOpen, add, setQty, changeSize, remove, clear, replace, addMany, notice, addBox, removeBox],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCart must be used inside CartProvider");
  return c;
}
