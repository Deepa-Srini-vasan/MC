import { existsSync } from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { getT, getLocale } from "@/i18n/server";
import { localeAlternates, ogLocale } from "@/i18n/seo";
import { HarvestRun } from "./HarvestRun";

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const title = t("game.metaTitle");
  const description = t("game.metaDescription");
  return {
    title,
    description,
    alternates: await localeAlternates("/play", locale),
    openGraph: { type: "website", title, description, url: "/play", locale: ogLocale(locale) },
  };
}

/** Game pictures added so far (public/game/<name>.webp); the rest are drawn as simple coloured shapes. */
const PICTURES = ["harvester", "mill", "foxtail", "ragi", "jowar", "bajra"];
function gamePictures(): string[] {
  return PICTURES.filter((n) => existsSync(path.join(process.cwd(), "public", "game", `${n}.webp`)));
}

export default async function PlayPage() {
  const t = await getT();
  return (
    <div className="wrap grid gap-6 py-8 sm:py-10">
      <header className="relative overflow-hidden rounded-[26px] bg-leaf-900 px-5 py-8 text-center text-white sm:px-10 sm:py-10">
        <div className="absolute inset-0 bg-[url('/world/bg-1200.webp')] bg-cover bg-center opacity-45" aria-hidden />
        <div className="absolute inset-0 bg-gradient-to-t from-leaf-900/90 via-leaf-900/50 to-transparent" aria-hidden />
        <div className="relative mx-auto grid max-w-2xl gap-2">
          <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl [text-shadow:0_2px_12px_rgba(0,0,0,.4)]">{t("game.title")}</h1>
          <p className="text-white/90">{t("game.intro")}</p>
        </div>
      </header>
      <HarvestRun pics={gamePictures()} />
    </div>
  );
}
