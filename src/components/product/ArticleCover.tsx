/**
 * Recipe / article cover. Uses the uploaded or linked photo when there is one; otherwise a
 * plain placeholder: a warm tone with a line drawing of a millet bowl (or an open book for articles).
 */
import { getT } from "@/i18n/server";

/** Quiet warm tones, picked per recipe so a list doesn't look identical. */
const PALETTES = ["#f6efe2", "#efe9df", "#f3ebe0", "#eef0ec", "#f4ede6"];

function pick(seed: string) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTES[h % PALETTES.length];
}

export async function ArticleCover({
  title,
  slug,
  cover,
  kind = "RECIPE",
  className = "",
  priority = false,
}: {
  title: string;
  slug: string;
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
  const bg = pick(slug);
  const t = await getT();
  const ink = "#1e3a68", gold = "#c47610";
  return (
    <div role="img" aria-label={t("recipes.card.coverAlt", { title })} className={`relative grid h-full w-full place-items-center overflow-hidden ${className}`} style={{ background: bg }}>
      <span aria-hidden className="absolute inset-3 border border-[#1e3a68]/15" />
      <svg viewBox="0 0 200 140" className="h-[58%] w-[58%] max-w-[220px]" aria-hidden fill="none" stroke={ink} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        {kind === "ARTICLE" ? (
          <g>
            <path d="M100 46c-18-10-40-10-58-4v64c18-6 40-6 58 4z" />
            <path d="M100 46c18-10 40-10 58-4v64c-18-6-40-6-58 4z" />
            <path d="M100 46v64" />
            <path d="M56 62c11-3 22-3 32 1M56 74c11-3 22-3 32 1M56 86c11-3 22-3 32 1M112 63c11-4 22-4 32-1M112 75c11-4 22-4 32-1" stroke={gold} strokeWidth="2" />
          </g>
        ) : (
          <g>
            <path d="M82 40c-5-7 5-10 0-17M100 36c-5-7 5-10 0-17M118 40c-5-7 5-10 0-17" stroke={gold} strokeWidth="2" />
            <path d="M48 66h104" />
            <path d="M48 66c0 30 24 46 52 46s52-16 52-46" />
            <path d="M86 112l-3 10h34l-3-10" />
            <g fill={gold} stroke="none">
              <circle cx="78" cy="60" r="2.5" /><circle cx="90" cy="57" r="2.5" /><circle cx="102" cy="59" r="2.5" /><circle cx="114" cy="56" r="2.5" /><circle cx="124" cy="60" r="2.5" />
            </g>
          </g>
        )}
      </svg>
    </div>
  );
}
