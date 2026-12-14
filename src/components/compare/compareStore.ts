"use client";

import { useSyncExternalStore } from "react";

/**
 * Products picked for comparison (max 3), kept in this browser only. Product slugs and names, no
 * personal data. Every read/write is wrapped: storage can be blocked (private mode) and the page
 * must still work.
 */
export const COMPARE_MAX = 3;
export type CompareItem = { slug: string; name: string };

const KEY = "mc_compare_v1";
const EVENT = "mc:compare";
const EMPTY: CompareItem[] = [];
let cached: { raw: string | null; items: CompareItem[] } = { raw: null, items: EMPTY };

function read(): CompareItem[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return cached.items;
  }
  if (raw === cached.raw) return cached.items;
  let items: CompareItem[] = EMPTY;
  try {
    const v = raw ? JSON.parse(raw) : [];
    if (Array.isArray(v)) {
      items = v
        .filter((x) => x && typeof x.slug === "string" && /^[a-z0-9-]{1,120}$/.test(x.slug))
        .slice(0, COMPARE_MAX)
        .map((x) => ({ slug: x.slug, name: String(x.name ?? x.slug).slice(0, 120) }));
    }
  } catch {}
  cached = { raw, items };
  return items;
}

function write(items: CompareItem[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items.slice(0, COMPARE_MAX)));
  } catch {
    // Storage blocked: keep the choice for this page view only.
    cached = { raw: cached.raw, items: items.slice(0, COMPARE_MAX) };
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  const onStorage = (e: StorageEvent) => e.key === KEY && cb();
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", onStorage);
  };
}

export function useCompare() {
  const items = useSyncExternalStore(subscribe, read, () => EMPTY);
  return {
    items,
    has: (slug: string) => items.some((i) => i.slug === slug),
    full: items.length >= COMPARE_MAX,
    /** Adds or removes; returns false when the list is already full. */
    toggle: (item: CompareItem) => {
      const now = read();
      if (now.some((i) => i.slug === item.slug)) { write(now.filter((i) => i.slug !== item.slug)); return true; }
      if (now.length >= COMPARE_MAX) return false;
      write([...now, item]);
      return true;
    },
    remove: (slug: string) => write(read().filter((i) => i.slug !== slug)),
    clear: () => write([]),
  };
}

export const compareHref = (items: CompareItem[]) => `/compare?ids=${items.map((i) => encodeURIComponent(i.slug)).join(",")}`;
