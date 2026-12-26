import Image from "next/image";
import Link from "next/link";
import { db } from "@/lib/core/db";
import { localizeCategories } from "@/lib/core/translate";
import { readSession } from "@/lib/auth/auth";
import { getSettings } from "@/lib/core/settings";
import { rupees } from "@/lib/core/money";
import { CartButton, MobileMenu, SearchToggle } from "./HeaderClient";
import { WishlistLink } from "./wishlist/WishlistLink";
import { LanguageSwitcher } from "./i18n/LanguageSwitcher";
import { getLocale, getT } from "@/i18n/server";
import { categoryIcon, UI_ICONS } from "@/lib/catalog/categoryIcons";
import { BUILD_A_BOX } from "@/lib/core/features";

/** Plain text link in the minimal bar: grey, darkens on hover with a thin underline. */
const LINK = "whitespace-nowrap py-2 underline-offset-[6px] decoration-[1.5px] decoration-grain-500 transition-colors hover:text-ink hover:underline";
/** Round icon button (search, account, wishlist, cart). */
export const ICON = "relative grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink transition-colors hover:bg-leaf-50 hover:text-leaf-800";

export async function SiteHeader() {
  const [categories, session, settings] = await Promise.all([
    db.category.findMany({ where: { parentId: null, isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, slug: true, name: true } }).then((rows) => localizeCategories(rows)),
    readSession(),
    getSettings(),
  ]);
  const t = await getT();
  // Menu words are much longer in these languages: their picture links show the words only on wider screens.
  const longWords = ["ta", "te", "ml", "kn"].includes(await getLocale());
  const linkWords = longWords ? "hidden lg:inline" : "";
  const recipesWords = longWords ? "hidden xl:inline" : "";
  const funWords = longWords ? "hidden" : "hidden xl:inline";
  const accountHref = session ? "/account" : "/login";
  const accountLabel = session ? t("header.myAccount") : t("header.logIn");
  // Signed-in customer with a profile photo: show it in place of the account icon.
  const avatar = session?.role === "CUSTOMER" ? (await db.user.findUnique({ where: { id: session.uid }, select: { avatarFile: true } }))?.avatarFile : null;
  return (
    <>
      <div className="bg-leaf-800 text-center text-[11px] font-semibold tracking-[.06em] text-leaf-50">
        <div className="wrap py-1.5">{t("header.topBar", { amount: rupees(settings.freeShippingAbovePaise) })}</div>
      </div>
      <header className="sticky top-0 z-30 border-b border-line/60 bg-paper/85 backdrop-blur-md">
        <div className="wrap relative flex h-16 items-center gap-2">
          <MobileMenu categories={categories} account={{ href: accountHref, label: accountLabel }} />
          <Link href="/" className="shrink-0" aria-label={t("header.homeLink")}>
            <Image src="/brand/nutri-foodzee-logo.webp" alt="Nutri Foodzee" width={150} height={58} priority className="h-9 w-auto sm:h-10" />
          </Link>

          <nav aria-label={t("header.mainNav")} className="ml-4 hidden items-center gap-4 text-[14px] lg:ml-8 lg:gap-5 xl:gap-6 font-semibold text-ink-soft md:flex [&>*]:shrink-0">
            {/* Shop: the categories in a small panel that opens on hover or keyboard focus. */}
            <div className="group relative">
              <Link href="/c/all" className={`${LINK} flex items-center gap-1`}>
                {t("header.shop")}
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 transition-transform group-hover:rotate-180" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
              </Link>
              <div className="invisible absolute -left-4 top-full z-40 pt-3 opacity-0 transition duration-150 group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
                <div className="grid w-[460px] grid-cols-2 gap-0.5 rounded-2xl border border-line bg-white p-2 shadow-[0_18px_40px_-18px_rgba(28,74,32,.35)]">
                  {categories.map((c) => {
                    const icon = categoryIcon(c.slug);
                    return (
                      <Link key={c.slug} href={`/c/${c.slug}`} className="flex items-center gap-3 rounded-xl px-2 py-1.5 text-ink hover:bg-leaf-50 hover:text-leaf-800">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {icon ? <img src={icon} alt="" className="h-10 w-12 shrink-0 rounded-lg bg-[#fdf6e9] object-contain" /> : <span aria-hidden className="h-10 w-12 shrink-0 rounded-lg bg-leaf-50" />}
                        {c.name}
                      </Link>
                    );
                  })}
                  <div className="col-span-2 mt-1 grid grid-cols-2 gap-2 border-t border-line pt-2">
                    {[
                      { href: "/c/all?combo=1", icon: "combos", label: t("header.combosShort") },
                      { href: "/c/all?offer=1", icon: "offers", label: t("header.offers") },
                    ].map((l) => (
                      <Link key={l.icon} href={l.href} className="flex items-center gap-3 rounded-xl bg-[#fdf6e9] px-2 py-1.5 font-bold text-ink hover:bg-grain-100">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={categoryIcon(l.icon)!} alt="" className="h-10 w-12 shrink-0 object-contain" />
                        {l.label}
                      </Link>
                    ))}
                  </div>
                  <div className="col-span-2 flex items-center justify-between px-3 pt-2 pb-1 text-[13px]">
                    <Link href="/c/all" className="font-bold text-leaf-700 hover:underline">{t("header.allProducts")} →</Link>
                    <Link href="/business" className="text-ink-soft hover:text-leaf-700">{t("header.forBusiness")}</Link>
                  </div>
                </div>
              </div>
            </div>
            {[
              { href: "/c/all?combo=1", icon: "combos", label: t("header.combosShort") },
              { href: "/c/all?offer=1", icon: "offers", label: t("header.offers") },
            ].map((l) => (
              <Link key={l.icon} href={l.href} aria-label={l.label} title={longWords ? l.label : undefined} className={`${LINK} flex items-center gap-1.5`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={categoryIcon(l.icon)!} alt="" className="-my-2 h-8 w-10 rounded-md object-contain" />
                <span className={linkWords}>{l.label}</span>
              </Link>
            ))}
            {BUILD_A_BOX && <Link href="/boxes" className={`${LINK} hidden lg:block`}>{t("header.buildBox")}</Link>}
            <Link href="/recipes" aria-label={t("header.recipes")} title={longWords ? t("header.recipes") : undefined} className={`${LINK} hidden items-center gap-1.5 lg:flex`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={categoryIcon("recipes")!} alt="" className="-my-2 h-8 w-10 rounded-md object-contain" />
              <span className={recipesWords}>{t("header.recipes")}</span>
            </Link>
            {/* Game and story book: icons only until the screen is wide enough for their names. */}
            {[
              { href: "/play", icon: "game", label: t("header.game") },
              { href: "/story", icon: "story", label: t("header.storyBook") },
            ].map((l) => (
              <Link key={l.icon} href={l.href} aria-label={l.label} title={l.label} className={`${LINK} flex items-center gap-1.5`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={categoryIcon(l.icon)!} alt="" className="-my-2 h-9 w-9 object-contain" />
                <span className={funWords}>{l.label}</span>
              </Link>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-0.5 sm:gap-1">
            <SearchToggle />
            <LanguageSwitcher className="mx-1 hidden shrink-0 lg:block" />
            <Link href={accountHref} aria-label={accountLabel} title={accountLabel} className={`${ICON} group hidden sm:grid`}>
              {avatar
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={`/api/account/avatar/${avatar}`} alt="" className="h-8 w-8 rounded-full object-cover ring-2 ring-leaf-600 ring-offset-2 ring-offset-paper transition-transform group-hover:scale-110" />
                // eslint-disable-next-line @next/next/no-img-element
                : <img src={UI_ICONS.account} alt="" className="h-7 w-7 transition-transform group-hover:scale-110" />}
            </Link>
            <WishlistLink loggedIn={!!session} className="!h-10 !w-10 text-ink hover:bg-leaf-50 hover:text-leaf-800" />
            <CartButton />
          </div>
        </div>
      </header>
      {/* Festive bunting hanging under the header (decoration only, scrolls away with the page). */}
      {/* Takes no space: the flags hang over the top of the page (e.g. over the home hero picture). */}
      <div aria-hidden className="pointer-events-none relative z-20 h-0 w-full">
        <div className="absolute inset-x-0 top-0 h-7 bg-[url('/brand/bunting.webp')] bg-[length:auto_100%] bg-[position:center_top] bg-repeat-x sm:h-9" />
      </div>
    </>
  );
}
