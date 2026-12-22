import Image from "next/image";
import Link from "next/link";
import { db } from "@/lib/core/db";
import { localizeCategories } from "@/lib/core/translate";
import { readSession } from "@/lib/auth/auth";
import { CartButton, MobileMenu } from "@/components/HeaderClient";
import { AnnouncementBar } from "@/components/AnnouncementBar";
import { HeaderShell } from "./HeaderShell";
import { WishlistLink } from "@/components/wishlist/WishlistLink";
import { LanguageSuggest } from "@/components/i18n/LanguageSuggest";
import { LanguageSwitcher } from "@/components/i18n/LanguageSwitcher";
import { getT } from "@/i18n/server";
import { BUILD_A_BOX } from "@/lib/core/features";

// Header that floats see-through over the full-screen hero art, then turns solid below it.
export async function HomeHeader() {
  const [categories, session] = await Promise.all([
    db.category.findMany({ where: { parentId: null, isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, slug: true, name: true } }).then((rows) => localizeCategories(rows)),
    readSession(),
  ]);
  // Signed-in customer with a profile photo: show it beside "My account".
  const avatar = session?.role === "CUSTOMER" ? (await db.user.findUnique({ where: { id: session.uid }, select: { avatarFile: true } }))?.avatarFile : null;
  const t = await getT();
  return (
    <HeaderShell>
      {/* store announcement (if switched on) sits inside the fixed header so the hero stays see-through below it */}
      <LanguageSuggest />
      <AnnouncementBar className="relative z-10" />
      {/* soft shade so the links stay readable over bright sky */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/45 to-transparent transition-opacity group-data-[solid=true]:opacity-0" />
      <div className="relative mx-auto flex h-20 max-w-[1400px] items-center gap-3 px-4 sm:px-8">
        <span className="rounded-full bg-white/90 text-ink md:hidden"><MobileMenu categories={categories} /></span>
        <Link href="/" className="flex shrink-0 items-center gap-2" aria-label={t("header.homeLink")}>
          {/* The wide logo on a white pill so it reads over the bright sky. */}
          <span className="grid h-12 place-items-center rounded-2xl bg-white/95 px-2.5 py-1 shadow-lg">
            <Image src="/brand/nutri-foodzee-logo.webp" alt="Nutri Foodzee" width={150} height={58} priority className="h-10 w-auto" />
          </span>
        </Link>

        <nav aria-label={t("header.mainNav")} className="no-scrollbar ml-auto hidden min-w-0 items-center gap-6 overflow-x-auto py-1 text-sm font-bold [text-shadow:0_1px_8px_rgba(0,0,0,.55)] group-data-[solid=true]:[text-shadow:none] lg:flex">
          {/* Tamil/Hindi names are longer: fewer categories, and the row scrolls rather than pushing the cart off screen. */}
          {categories.slice(0, t.locale === "en" ? 5 : 3).map((c) => (
            <Link key={c.slug} href={`/c/${c.slug}`} className="whitespace-nowrap hover:text-grain-300 group-data-[solid=true]:hover:text-leaf-700">{c.name}</Link>
          ))}
          {BUILD_A_BOX && <Link href="/boxes" className="whitespace-nowrap hover:text-grain-300 group-data-[solid=true]:hover:text-leaf-700">{t("header.buildBox")}</Link>}
          <Link href="/recipes" className="whitespace-nowrap hover:text-grain-300 group-data-[solid=true]:hover:text-leaf-700">{t("header.recipes")}</Link>
          <Link href="/business" className="whitespace-nowrap hover:text-grain-300 group-data-[solid=true]:hover:text-leaf-700">{t("header.forBusiness")}</Link>
        </nav>

        <div className="ml-auto flex items-center gap-2 lg:ml-6">
          {/* md and up only: below that the switcher is in the menu (the row is full at phone/small-tablet widths in Tamil) */}
          <LanguageSwitcher className="hidden shrink-0 md:block" />
          <Link href={session ? "/account" : "/login"} className="hidden items-center whitespace-nowrap rounded-full px-3 py-2 text-sm font-bold [text-shadow:0_1px_8px_rgba(0,0,0,.55)] group-data-[solid=true]:[text-shadow:none] hover:text-grain-300 group-data-[solid=true]:hover:text-leaf-700 sm:inline-flex sm:items-center sm:gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {avatar && <img src={`/api/account/avatar/${avatar}`} alt="" className="h-7 w-7 rounded-full object-cover ring-2 ring-white/90" />}
            {session ? t("header.myAccount") : t("header.logIn")}
          </Link>
          <Link href="/c/all" className="whitespace-nowrap rounded-full border border-white/80 bg-black/10 px-4 py-2 text-sm font-bold backdrop-blur-sm transition hover:bg-white hover:text-ink group-data-[solid=true]:border-leaf-700 group-data-[solid=true]:bg-leaf-700 group-data-[solid=true]:text-white">
            {t("header.shopNow")}
          </Link>
          <WishlistLink loggedIn={!!session} className="[filter:drop-shadow(0_1px_4px_rgba(0,0,0,.5))] hover:text-grain-300 group-data-[solid=true]:[filter:none] group-data-[solid=true]:hover:text-leaf-700" />
          <CartButton />
        </div>
      </div>
    </HeaderShell>
  );
}
