/**
 * Recipe / article cover. Uses the uploaded or linked photo when there is one; otherwise the
 * millet-world welcome scene.
 */
import { getT } from "@/i18n/server";

/** Shown when a recipe or article has no cover photo of its own. */
const FALLBACK = "/world/princess-welcome.webp";

export async function ArticleCover({
  title,
  cover,
  className = "",
  priority = false,
}: {
  title: string;
  /** Kept for callers; the fallback picture is the same for every recipe and article. */
  slug?: string;
  cover: string | null | undefined;
  kind?: string;
  className?: string;
  priority?: boolean;
}) {
  if (cover) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={cover} alt={title} loading={priority ? "eager" : "lazy"} className={`h-full w-full object-cover ${className}`} />
    );
  }
  const t = await getT();
  // No photo yet: the millet-world scene (client artwork) stands in, so cards never look empty.
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={FALLBACK} alt={t("recipes.card.coverAlt", { title })} loading={priority ? "eager" : "lazy"} className={`h-full w-full object-cover ${className}`} />
  );
}
