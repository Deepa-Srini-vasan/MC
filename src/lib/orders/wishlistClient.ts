"use client";

import { useEffect, useSyncExternalStore } from "react";

/**
 * Wishlist state shared by every heart and the header count, without a provider.
 * Logged in: the server is the source of truth. Logged out: kept in localStorage and
 * merged into the account the next time a page loads with a session.
 */
type State = { ids: string[]; ready: boolean; loggedIn: boolean };

const KEY = "nfz_wishlist_v1";
const MAX_LOCAL = 100;
let state: State = { ids: [], ready: false, loggedIn: false };
const SERVER_STATE: State = state;
const listeners = new Set<() => void>();
let initP: Promise<void> | null = null;

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function readLocal(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, MAX_LOCAL) : [];
  } catch {
    return [];
  }
}

function writeLocal(ids: string[]) {
  try {
    if (ids.length) localStorage.setItem(KEY, JSON.stringify(ids.slice(0, MAX_LOCAL)));
    else localStorage.removeItem(KEY);
  } catch {}
}

const post = (body: unknown) =>
  fetch("/api/wishlist", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Loads the wishlist (and merges a guest list into the account). Pass force after login/logout. */
export function initWishlist(force = false) {
  if (initP && !force) return initP;
  initP = (async () => {
    const local = readLocal();
    try {
      const r = await fetch("/api/wishlist", { cache: "no-store" }).then((x) => x.json());
      if (r?.loggedIn) {
        let ids: string[] = Array.isArray(r.ids) ? r.ids : [];
        if (local.length) {
          const m = await post({ action: "merge", productIds: local }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
          if (Array.isArray(m?.ids)) {
            ids = m.ids;
            writeLocal([]);
          }
        }
        set({ ids, loggedIn: true, ready: true });
        return;
      }
    } catch {}
    set({ ids: local, loggedIn: false, ready: true });
  })();
  return initP;
}

/** Adds or removes a product. Optimistic; rolls back if the server refuses. Returns the new state. */
export async function setWishlisted(productId: string, on: boolean) {
  const prev = state.ids;
  const next = on ? [productId, ...prev.filter((x) => x !== productId)] : prev.filter((x) => x !== productId);
  set({ ids: next });
  if (!state.loggedIn) {
    writeLocal(next);
    return on;
  }
  try {
    const r = await post({ action: "toggle", productId, on });
    if (r.status === 401) {
      // Session ended: keep it on this device instead.
      writeLocal(next);
      set({ loggedIn: false });
      return on;
    }
    if (!r.ok) throw new Error();
    return on;
  } catch {
    set({ ids: prev });
    return !on;
  }
}

function subscribe(l: () => void) {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY && !state.loggedIn) set({ ids: readLocal() });
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
}

export function useWishlist() {
  const s = useSyncExternalStore(subscribe, () => state, () => SERVER_STATE);
  useEffect(() => {
    initWishlist();
  }, []);
  return s;
}
