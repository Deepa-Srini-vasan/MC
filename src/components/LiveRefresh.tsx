"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/** Stops before the Track page's one-hour cookie ends, so the order never vanishes from an open page. */
const PAUSE_AFTER_MS = 50 * 60_000;

/**
 * Fetches the page again every `everyMs` while the tab is visible, and as soon as the customer comes back to it.
 * The texts come from the server, so `checked` always shows when the server really answered.
 */
export function LiveRefresh({ everyMs, checked, paused, again }: { everyMs: number; checked: string; paused: string; again: string }) {
  const router = useRouter();
  const [stopped, setStopped] = useState(false);
  useEffect(() => {
    const started = Date.now();
    let last = started;
    const check = () => {
      if (document.hidden) return;
      if (Date.now() - started > PAUSE_AFTER_MS) return setStopped(true);
      last = Date.now();
      router.refresh();
    };
    const id = window.setInterval(check, everyMs);
    const back = () => { if (Date.now() - last > 10_000) check(); };
    document.addEventListener("visibilitychange", back);
    return () => { window.clearInterval(id); document.removeEventListener("visibilitychange", back); };
  }, [router, everyMs]);
  if (stopped) return <p className="text-xs text-ink-soft">{paused} <button type="button" onClick={() => window.location.reload()} className="font-semibold text-leaf-800 underline">{again}</button></p>;
  return <p className="text-xs text-ink-soft">{checked}</p>;
}
