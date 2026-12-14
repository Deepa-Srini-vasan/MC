"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Re-renders the page every few seconds while the tab is visible, so new chat messages show up. */
export function AutoRefresh({ everyMs }: { everyMs: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = window.setInterval(() => { if (!document.hidden) router.refresh(); }, everyMs);
    return () => window.clearInterval(id);
  }, [router, everyMs]);
  return null;
}
