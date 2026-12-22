import { existsSync } from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { getT, getLocale } from "@/i18n/server";
import { localeAlternates, ogLocale } from "@/i18n/seo";
import { StoryBook } from "./StoryBook";
import { STORY_FILES } from "./storyPages";

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const title = t("story.metaTitle");
  const description = t("story.metaDescription");
  return {
    title,
    description,
    alternates: await localeAlternates("/story", locale),
    openGraph: { type: "website", title, description, url: "/story", locale: ogLocale(locale) },
  };
}

/** Story pictures added so far (public/story/<name>.webp); the others show part of the millet-world background. */
function storyPictures(): string[] {
  return STORY_FILES.filter((n) => existsSync(path.join(process.cwd(), "public", "story", `${n}.webp`)));
}

export default async function StoryPage() {
  const t = await getT();
  return (
    <div className="wrap grid gap-8 py-8 sm:py-10">
      <header className="mx-auto grid max-w-2xl gap-2 text-center">
        <h1 className="font-display text-3xl font-bold tracking-tight text-leaf-800 sm:text-4xl">{t("story.title")}</h1>
        <p className="text-ink-soft">{t("story.intro")}</p>
      </header>
      <StoryBook pics={storyPictures()} />
    </div>
  );
}
