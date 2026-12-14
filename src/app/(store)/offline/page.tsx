import type { Metadata } from "next";
import { Sparkle } from "@/components/story/Scenery";
import { RetryButton } from "./RetryButton";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("header.offline.metaTitle"), robots: { index: false, follow: false } };
}

/** Shown by the service worker (public/sw.js) when a page can't be loaded without internet. */
export default async function OfflinePage() {
  const t = await getT();
  return (
    <div className="wrap grid place-items-center py-16 sm:py-24">
      <div className="storybook-card grid max-w-lg justify-items-center gap-4 px-6 py-10 text-center sm:px-12">
        <svg viewBox="0 0 120 90" className="h-28 w-36" aria-hidden>
          <path d="M20 70c-12 0-16-16-4-20-2-14 16-20 24-10 6-16 30-14 32 2 14-2 20 16 8 22z" fill="#e4f3ff" stroke="#3a2717" strokeWidth="3" strokeLinejoin="round" />
          <path d="M44 52c4-3 9-3 13 0M50 44v.1M64 44v.1" stroke="#3a2717" strokeWidth="3" strokeLinecap="round" />
          <path d="M40 78l-4 8M58 78l-4 8M76 78l-4 8" stroke="#7cc4ff" strokeWidth="3" strokeLinecap="round" />
        </svg>
        <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-[.22em] text-grain-700">
          <Sparkle className="h-3 w-3" color="#d4931a" /> {t("header.offline.eyebrow")} <Sparkle className="h-3 w-3" color="#d4931a" />
        </span>
        <h1 className="text-3xl sm:text-4xl">{t("header.offline.title")}</h1>
        <p className="font-semibold text-ink-soft">
          {t("header.offline.body")}
        </p>
        <RetryButton />
      </div>
    </div>
  );
}
