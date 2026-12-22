import Link from "next/link";
import { BANNER_COLORS, getStoreContent } from "@/lib/content/storeContent";
import { getT } from "@/i18n/server";

/** Slim store-wide announcement set on Admin → Store info & banner. Renders nothing when off. */
export async function AnnouncementBar({ className = "" }: { className?: string }) {
  const c = await getStoreContent();
  if (!c.bannerOn || !c.bannerText) return null;
  const t = await getT();
  const color = BANNER_COLORS[c.bannerColor];
  const external = c.bannerLink.startsWith("https://");
  return (
    <div role="region" aria-label={t("header.announcement")} className={`${color.className} ${className}`}>
      <p className="mx-auto max-w-[1400px] px-4 py-1.5 text-center text-xs font-bold leading-snug sm:text-sm">
        {c.bannerText}
        {c.bannerLink &&
          (external ? (
            <a href={c.bannerLink} target="_blank" rel="noopener noreferrer" className={`ml-2 whitespace-nowrap ${color.linkClass}`}>
              {t("common.learnMore")}<span className="sr-only">{t("header.newTab")}</span>
            </a>
          ) : (
            <Link href={c.bannerLink} className={`ml-2 whitespace-nowrap ${color.linkClass}`}>{t("common.learnMore")}</Link>
          ))}
      </p>
    </div>
  );
}
