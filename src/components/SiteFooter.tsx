import Image from "next/image";
import Link from "next/link";
import { getGrievanceOfficer, getStoreContent, getStoreLegal, hasGrievanceOfficer, telHref, waHref, trackingConfig } from "@/lib/content/storeContent";
import { CookieSettingsLink } from "./analytics/Analytics";
import { LanguageSwitcher } from "./i18n/LanguageSwitcher";
import { getT } from "@/i18n/server";
import { rich } from "@/app/(store)/account/rich";
import { NewsletterForm } from "./NewsletterForm";
import { db } from "@/lib/core/db";
import { liveCategoryWhere } from "@/lib/catalog/catalog";
import { BUILD_A_BOX } from "@/lib/core/features";

const PROMISES = [
  { key: "millets", icon: "/brand/icons/badge-millet.webp" },
  { key: "noMaida", icon: "/brand/icons/badge-flask.webp" },
  { key: "noPalm", icon: "/brand/icons/badge-leaf.webp" },
  { key: "made", icon: "/brand/icons/ui-home.webp" },
] as const;

export async function SiteFooter() {
  const [c, t, officer, legal, liveSlugs] = await Promise.all([
    getStoreContent(), getT(), getGrievanceOfficer(), getStoreLegal(),
    // The shop links below are fixed; one whose category is switched off (or deleted) is left out.
    db.category.findMany({ where: liveCategoryWhere, select: { slug: true } }).then((r) => new Set(r.map((x) => x.slug))),
  ]);
  const hasContact = !!(c.phone || c.whatsapp || c.email);
  return (
    <footer className="mt-24 text-white">
      {/* Rolling green hills (decoration only), echoing the valley scene at the top of the home page. */}
      <div aria-hidden className="pointer-events-none relative -mb-px h-12 sm:h-16">
        <span aria-hidden className="art art-hills absolute inset-x-0 bottom-0 h-full w-full" />
        <svg className="art-off-hills absolute inset-x-0 bottom-0 h-full w-full" viewBox="0 0 1200 100" preserveAspectRatio="none">
          <path d="M0 62C140 30 260 34 380 52s240 30 380 4 300-44 440-10v54H0z" fill="rgb(var(--leaf-600))" />
          <path d="M0 78c160-26 300-24 450-6s290 22 430 0 220-26 320-12v40H0z" fill="rgb(var(--leaf-800))" />
        </svg>
      </div>
      <div className="bg-leaf-800">
      {/* Promise strip above the columns, with the same icons used across the site */}
      <div className="border-b border-white/10">
        <ul className="wrap flex flex-wrap justify-center gap-2.5 py-6 text-sm font-semibold text-leaf-800">
          {PROMISES.map((p) => (
            <li key={p.key} className="flex items-center gap-2 rounded-full bg-paper py-1.5 pl-1.5 pr-4 shadow-[0_6px_16px_-10px_rgba(0,0,0,.6)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.icon} alt="" className="h-7 w-7 object-contain" />{t(`footer.promise.${p.key}`)}
            </li>
          ))}
        </ul>
      </div>
      <div className="pt-12">
        <div className="wrap grid gap-10 pb-12 sm:grid-cols-2 lg:grid-cols-[1.3fr_1fr_1fr_1.2fr]">
          <div className="grid content-start gap-3">
            <span className="grid w-max place-items-center rounded-[22px] bg-paper px-4 py-2.5 shadow-[0_10px_22px_-14px_rgba(0,0,0,.6)]">
              <Image src="/brand/nutri-foodzee-logo.webp" alt="Nutri Foodzee" width={150} height={58} className="h-12 w-auto" />
            </span>
            <p className="text-sm text-white/70">
              {t("footer.blurb")}
            </p>
            {/* Set in Admin → Store info & banner → Legal & bank details */}
            <p className="text-xs text-white/70">{t("footer.fssai")} <span className="font-mono">{legal.fssai || t("footer.toBeAdded")}</span></p>
            <div className="mt-2 grid gap-2">
              <span className="text-sm font-bold text-grain-300">{t("common.lang.label")}</span>
              <LanguageSwitcher variant="list" className="[&_a:not([aria-current])]:text-white/80 [&_a:not([aria-current])]:ring-white/25 [&_a:hover:not([aria-current])]:bg-white/10" />
            </div>
          </div>
          <div className="grid content-start gap-2 text-sm">
            <span className="mb-1 font-display text-lg font-semibold text-grain-300">{t("footer.shop.title")}</span>
            {liveSlugs.has("noodles-pasta") && <Link href="/c/noodles-pasta" className="text-white/80 hover:text-white hover:underline">{t("footer.shop.noodlesPasta")}</Link>}
            {liveSlugs.has("muesli") && <Link href="/c/muesli" className="text-white/80 hover:text-white hover:underline">{t("footer.shop.muesli")}</Link>}
            {liveSlugs.has("kids-health-mix") && <Link href="/c/kids-health-mix" className="text-white/80 hover:text-white hover:underline">{t("footer.shop.kidsHealthMix")}</Link>}
            {liveSlugs.has("snacks") && <Link href="/c/snacks" className="text-white/80 hover:text-white hover:underline">{t("footer.shop.snacks")}</Link>}
            <Link href="/c/all?combo=1" className="text-white/80 hover:text-white hover:underline">{t("footer.shop.combos")}</Link>
            {BUILD_A_BOX && <Link href="/boxes" className="text-white/80 hover:text-white hover:underline">{t("footer.shop.buildBox")}</Link>}
            <Link href="/recipes" className="text-white/80 hover:text-white hover:underline">{t("footer.shop.recipes")}</Link>
            <Link href="/gift-cards" className="text-white/80 hover:text-white hover:underline">{t("footer.shop.giftCards")}</Link>
            <Link href="/business" className="text-white/80 hover:text-white hover:underline">{t("footer.shop.wholesale")}</Link>
            <Link href="/play" className="text-white/80 hover:text-white hover:underline">{t("footer.shop.play")}</Link>
            <Link href="/story" className="text-white/80 hover:text-white hover:underline">{t("footer.shop.story")}</Link>
          </div>
          <div className="grid content-start gap-2 text-sm">
            <span className="mb-1 font-display text-lg font-semibold text-grain-300">{t("footer.help.title")}</span>
            <Link href="/track" className="text-white/80 hover:text-white hover:underline">{t("footer.help.track")}</Link>
            <Link href="/faq" className="text-white/80 hover:text-white hover:underline">{t("footer.help.faq")}</Link>
            <Link href="/policies/shipping" className="text-white/80 hover:text-white hover:underline">{t("footer.policies.shipping")}</Link>
            <Link href="/policies/returns" className="text-white/80 hover:text-white hover:underline">{t("footer.policies.returns")}</Link>
            <Link href="/policies/privacy" className="text-white/80 hover:text-white hover:underline">{t("footer.policies.privacy")}</Link>
            <Link href="/policies/terms" className="text-white/80 hover:text-white hover:underline">{t("footer.policies.terms")}</Link>
            <Link href="/privacy-request" className="text-white/80 hover:text-white hover:underline">{t("footer.contact.privacyRequest")}</Link>
            {trackingConfig(c) && <CookieSettingsLink className="justify-self-start text-left hover:text-white hover:underline" />}
          </div>
          <div className="grid content-start gap-2 text-sm">
            <span className="mb-1 font-display text-lg font-semibold text-grain-300">{t("footer.contact.title")}</span>
            <p className="text-white/70">MM Nutri Foodzee Pvt Ltd<br />{c.address}</p>
            {c.phone && <a href={telHref(c.phone)} className="text-white/70 hover:text-white hover:underline">{t("footer.contact.call", { phone: c.phone })}</a>}
            {c.whatsapp && <a href={waHref(c.whatsapp)} target="_blank" rel="noopener noreferrer" className="text-white/70 hover:text-white hover:underline">{t("footer.contact.whatsapp")}<span className="sr-only">{t("header.newTab")}</span></a>}
            {c.email && <a href={`mailto:${c.email}`} className="break-all text-white/70 hover:text-white hover:underline">{c.email}</a>}
            {c.hours && <p className="text-xs text-white/70">{c.hours}</p>}
            {!hasContact && <p className="text-white/70">{t("footer.contact.missing")} <span className="font-mono">{t("footer.toBeAdded")}</span></p>}
            {hasGrievanceOfficer(officer)
              ? <Link href="/policies/privacy#grievance" className="text-xs text-white/70 hover:text-white hover:underline">{t("footer.contact.grievanceOfficer", { name: officer.name })}</Link>
              : <Link href="/policies/privacy#grievance" className="text-xs text-white/70 hover:text-white hover:underline">{t("footer.contact.grievance")}</Link>}
            <div className="mt-4 border-t border-white/10 pt-4"><NewsletterForm /></div>
          </div>
        </div>
      </div>
      <div className="border-t border-white/10 bg-leaf-900">
        <div className="wrap flex w-full flex-wrap justify-between gap-2 py-5 text-xs text-white/60">
          <span>{t("footer.copyright", { year: new Date().getFullYear() })}</span>
          <span>{t("footer.origin")}</span>
        </div>
        {/* Who built the site */}
        <p className="wrap flex w-full items-center justify-center gap-2 border-t border-white/10 pb-24 pt-4 text-center sm:pb-4 text-xs text-white/70">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/icons/badge-heart.webp" alt="" loading="lazy" className="h-6 w-6 shrink-0 object-contain" />
          <span>
            {rich(t("footer.credit"), {
              company: (
                <a href="https://wsplhosting.com" target="_blank" rel="noopener" className="font-semibold text-grain-300 underline decoration-grain-300/40 underline-offset-4 hover:text-white hover:decoration-white">
                  Wspl Hosting Solution OPC Private Limited<span className="sr-only">{t("header.newTab")}</span>
                </a>
              ),
            })}
          </span>
        </p>
      </div>
      </div>
    </footer>
  );
}
