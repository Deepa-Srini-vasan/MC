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
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/world/princess-dreaming.webp" alt="" width={1000} height={682} className="h-auto w-full max-w-[320px]" />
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
