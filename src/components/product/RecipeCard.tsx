import Link from "next/link";
import { ArticleCover } from "./ArticleCover";
import { totalMinutes, splitList, type ArticleListItem } from "@/lib/content/articles";
import { getT } from "@/i18n/server";
import { minutesText, recipeTag, kindLabel } from "./recipeText";

/** Card for a recipe or article (lists, related, product page strip). */
export async function RecipeCard({ a, compact = false }: { a: ArticleListItem; compact?: boolean }) {
  const t = await getT();
  const time = minutesText(t, totalMinutes(a));
  const tags = splitList(a.tags).slice(0, 2);
  return (
    <article className="group flex flex-col overflow-hidden rounded-md border border-line bg-white transition-shadow hover:shadow-[0_14px_30px_-20px_rgba(20,30,50,.45)]">
      <Link href={`/recipes/${a.slug}`} className="block border-b border-line" tabIndex={-1} aria-hidden>
        <div className={`overflow-hidden ${compact ? "aspect-[16/10]" : "aspect-[4/3]"}`}>
          <ArticleCover title={a.title} slug={a.slug} cover={a.coverImage} kind={a.kind} className="transition duration-300 group-hover:scale-[1.02]" />
        </div>
      </Link>
      <div className="flex flex-1 flex-col gap-1.5 p-4">
        <span className="eyebrow">
          {kindLabel(t, a.kind)}
        </span>
        <Link href={`/recipes/${a.slug}`} className="font-display text-lg font-semibold leading-snug group-hover:text-leaf-700">{a.title}</Link>
        {!compact && a.excerpt && <p className="line-clamp-2 text-sm text-ink-soft">{a.excerpt}</p>}
        {(time || a.serves || tags.length > 0) && (
          <p className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs font-medium text-ink-soft">
            {time && <span><span aria-hidden>⏱ </span>{time}</span>}
            {a.serves ? <span><span aria-hidden>🍽 </span>{t("recipes.card.serves", { count: a.serves })}</span> : null}
            {!compact && tags.map((tag) => <span key={tag} className="text-grain-700">#{recipeTag(t, tag)}</span>)}
          </p>
        )}
      </div>
    </article>
  );
}
