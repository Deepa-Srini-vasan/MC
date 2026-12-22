import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { Sparkle } from "@/components/story/Scenery";
import { SWATCHES, type BannerConfig, type NewsletterConfig, type TextConfig, type Swatch, type NeedsConfig, type ReelsConfig } from "@/lib/content/homeSectionTypes";
import { MarkdownLite, inline, parseBlocks, titledItem } from "./MarkdownLite";

/**
 * Presentational pieces of the home page builder. No data loading here, so the admin editor
 * can show the same thing as a live preview.
 */

/** A picture from /public, an upload or an https address. Lazy by default (sections sit below the hero). */
export function SectionImage({ src, alt, sizes, className = "object-cover" }: { src: string; alt: string; sizes: string; className?: string }) {
  // Uploads (served by /api/media) and other sites skip the optimiser, like product photos do.
  const remote = /^(https:\/\/|\/api\/)/.test(src);
  return <Image src={src} alt={alt} fill sizes={sizes} className={className} unoptimized={remote} />;
}

/** Link that uses the router for site pages, a plain anchor for #parts and other sites. */
export function SmartLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  if (href.startsWith("/")) return <Link href={href} className={className}>{children}</Link>;
  if (href.startsWith("#")) return <a href={href} className={className}>{children}</a>;
  return <a href={href} className={className} rel="noopener noreferrer" target="_blank">{children}</a>;
}

/**
 * Small label above a section heading. With an icon (client artwork chosen per section type in
 * HomeSections), the icon replaces the default leaf mark.
 */
export function Eyebrow({ text, icon, className = "" }: { text: string; icon?: string | null; className?: string }) {
  return (
    <span className={`eyebrow ${icon ? "has-icon" : ""} ${className}`}>
      {icon && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={icon} alt="" aria-hidden className="-my-3 h-12 w-12 shrink-0 object-contain" />
      )}
      {text}
    </span>
  );
}

export function SectionHeading({
  eyebrow, heading, subtext, align = "left", seeAll, id, eyebrowIcon,
}: { eyebrow?: string; heading?: string; subtext?: string; align?: "left" | "center"; seeAll?: { label: string; link: string } | null; id?: string; eyebrowIcon?: string | null }) {
  if (!eyebrow && !heading && !subtext && !seeAll) return null;
  const center = align === "center";
  return (
    <div className={`flex items-end gap-4 ${center ? "mb-10 justify-center text-center" : "mb-8 justify-between border-b border-line pb-4"}`}>
      <div className={`grid gap-2 ${center ? "justify-items-center" : ""}`}>
        {eyebrow && <Eyebrow text={eyebrow} icon={eyebrowIcon} />}
        {heading && <h2 id={id} className="text-3xl sm:text-[2.35rem] sm:leading-tight">{heading}</h2>}
        {center && heading && <span className="rule" aria-hidden />}
        {subtext && <p className="text-ink-soft">{subtext}</p>}
      </div>
      {seeAll && seeAll.label && seeAll.link && <SmartLink href={seeAll.link} className="shrink-0 text-sm font-semibold uppercase tracking-[.08em] text-leaf-700 underline-offset-4 hover:underline">{seeAll.label} →</SmartLink>}
    </div>
  );
}

const btnFor = (bg: Swatch) => (SWATCHES[bg].dark ? "btn-accent" : "btn-primary");

/* ---------------- Banners ---------------- */

/** Full-width or half-width banner: picture with a soft colour fade and text over it. */
export function BannerSlide({ c, half = false }: { c: BannerConfig; half?: boolean }) {
  const sw = SWATCHES[c.bg];
  return (
    <div className={`relative isolate flex h-full overflow-hidden rounded-md border border-line ${sw.cls} ${half ? "min-h-[240px] sm:min-h-[280px]" : "min-h-[280px] sm:min-h-[360px]"}`}>
      {c.imageUrl && (
        <>
          <div className={`absolute inset-y-0 right-0 -z-10 ${half ? "w-full" : "w-full md:w-[62%]"}`}>
            <SectionImage src={c.imageUrl} alt={c.imageAlt} sizes={half ? "(min-width: 768px) 50vw, 100vw" : "(min-width: 768px) 62vw, 100vw"} />
          </div>
          <div
            className="absolute inset-0 -z-10"
            style={{ background: half ? `linear-gradient(90deg, ${sw.hex} 0%, ${sw.hex}e6 45%, ${sw.hex}00 100%)` : `linear-gradient(90deg, ${sw.hex} 0%, ${sw.hex} 40%, ${sw.hex}00 78%)` }}
          />
        </>
      )}
      <div className={`relative grid content-center gap-3 p-7 sm:p-10 ${half ? "max-w-sm" : "max-w-lg"}`}>
        {c.eyebrow && <span className={`eyebrow ${sw.dark ? "!text-grain-300" : ""}`}>{c.eyebrow}</span>}
        {c.headline && <h2 className={`${half ? "text-2xl sm:text-3xl" : "text-3xl sm:text-4xl"} ${sw.dark ? "text-white" : ""}`}>{c.headline}</h2>}
        {c.subtext && <p className={`text-lg ${sw.dark ? "text-white/80" : "text-ink-soft"}`}>{c.subtext}</p>}
        {c.buttonLabel && c.buttonLink && <SmartLink href={c.buttonLink} className={`${btnFor(c.bg)} mt-1 justify-self-start px-7 py-3.5 text-base`}>{c.buttonLabel}</SmartLink>}
      </div>
    </div>
  );
}

/** Call to action over a full-width picture: text in a soft card in the middle, picture all round it. */
export function CoverBanner({ c, eyebrowIcon }: { c: BannerConfig; eyebrowIcon?: string | null }) {
  return (
    <div className="relative isolate grid min-h-[360px] place-items-center overflow-hidden rounded-[28px] px-5 py-12 shadow-[0_20px_40px_-24px_rgba(40,32,20,.5)] sm:min-h-[440px] sm:px-10">
      {c.imageUrl && <div className="absolute inset-0 -z-10"><SectionImage src={c.imageUrl} alt={c.imageAlt} sizes="(min-width: 1280px) 1200px, 100vw" /></div>}
      <div className="grid max-w-xl justify-items-center gap-3 rounded-[24px] bg-white/80 px-6 py-7 text-center shadow-[0_12px_30px_-16px_rgba(40,32,20,.45)] backdrop-blur-sm sm:px-10 sm:py-9">
        {c.eyebrow && <Eyebrow text={c.eyebrow} icon={eyebrowIcon} />}
        {c.headline && <h2 className="text-3xl leading-tight sm:text-4xl">{c.headline}</h2>}
        {c.subtext && <p className="text-base text-ink-soft sm:text-lg">{c.subtext}</p>}
        {c.buttonLabel && c.buttonLink && <SmartLink href={c.buttonLink} className="btn-primary mt-1 px-7 py-3.5 text-base">{c.buttonLabel}</SmartLink>}
      </div>
    </div>
  );
}

/** Storybook chapter: picture beside the text, with a drop cap. Used for split banners on the page colour. */
export function StoryBanner({ c }: { c: BannerConfig }) {
  const right = c.imageSide === "right";
  return (
    <article id={c.anchor || undefined} className={`grid scroll-mt-28 items-center gap-8 md:grid-cols-2 md:gap-14 ${right ? "md:[&>figure]:order-2" : ""}`}>
      <figure className="relative">
        <div className="relative aspect-[5/4] overflow-hidden rounded-md border border-line bg-grain-50">
          {c.imageUrl && <SectionImage src={c.imageUrl} alt={c.imageAlt} sizes="(min-width: 768px) 50vw, 100vw" />}
        </div>
        <Sparkle className={`absolute -top-3 ${right ? "-left-3" : "-right-3"} h-8 w-8 animate-twinkle`} color="#eab12f" />
      </figure>
      <div className="grid content-center gap-4">
        {c.eyebrow && <span className="eyebrow">{c.eyebrow}</span>}
        {c.headline && <h2 className="text-3xl leading-tight sm:text-4xl">{c.headline}</h2>}
        {c.subtext && (
          <p className="text-lg leading-relaxed text-ink-soft first-letter:float-left first-letter:mr-2 first-letter:font-display first-letter:text-6xl first-letter:font-semibold first-letter:leading-[.85] first-letter:text-leaf-700">
            {c.subtext}
          </p>
        )}
        {c.buttonLabel && c.buttonLink && <SmartLink href={c.buttonLink} className="btn-primary justify-self-start px-7 py-3.5 text-base">{c.buttonLabel}</SmartLink>}
      </div>
    </article>
  );
}

/** Coloured panel with the picture on one side (e.g. the subscription "Royal delivery" panel). */
export function PanelBanner({ c, eyebrowIcon }: { c: BannerConfig; eyebrowIcon?: string | null }) {
  const sw = SWATCHES[c.bg];
  const left = c.imageSide === "left";
  return (
    <div id={c.anchor || undefined} className={`relative grid scroll-mt-28 overflow-hidden rounded-md ${sw.dark ? "" : "border border-line"} ${sw.cls} ${!c.imageUrl ? "" : left ? "md:grid-cols-[.8fr_1.2fr]" : "md:grid-cols-[1.2fr_.8fr]"}`}>
      <div className={`relative z-10 grid content-center gap-4 p-8 sm:p-12 ${left ? "md:order-2" : ""} ${!c.imageUrl ? "md:grid-cols-[1fr_auto] md:items-center md:gap-x-12" : ""}`}>
        <div className="grid gap-3">
          {c.eyebrow && <Eyebrow text={c.eyebrow} icon={eyebrowIcon} className={sw.dark ? "!text-grain-300" : ""} />}
          {c.headline && <h2 className={`text-3xl sm:text-4xl ${sw.dark ? "text-white" : ""}`}>{c.headline}</h2>}
          {c.subtext && <p className={`max-w-2xl text-lg ${sw.dark ? "text-white/80" : "text-ink-soft"}`}>{c.subtext}</p>}
        </div>
        {c.buttonLabel && c.buttonLink && <SmartLink href={c.buttonLink} className={`${btnFor(c.bg)} justify-self-start px-7 py-3.5 text-base`}>{c.buttonLabel}</SmartLink>}
      </div>
      {c.imageUrl && (
        <div className="relative min-h-56">
          <SectionImage src={c.imageUrl} alt={c.imageAlt} sizes="(min-width: 768px) 40vw, 100vw" />
          <div
            className="absolute inset-0"
            style={{ background: `linear-gradient(${left ? "270deg" : "90deg"}, ${sw.hex} 0%, ${sw.hex}4d 45%, ${sw.hex}00 100%)` }}
          />
        </div>
      )}
    </div>
  );
}

/* ---------------- Text ---------------- */

function Buttons({ buttons, center }: { buttons: TextConfig["buttons"]; center?: boolean }) {
  if (!buttons.length) return null;
  return (
    <div className={`flex flex-wrap gap-3 ${center ? "justify-center" : ""}`}>
      {buttons.map((b, i) => b.link && (
        <SmartLink key={i} href={b.link} className={`${b.kind === "ghost" ? "btn-ghost" : b.kind === "accent" ? "btn-accent" : "btn-primary"} px-7 py-3.5 text-base`}>{b.label}</SmartLink>
      ))}
    </div>
  );
}

export function TextView({ c, eyebrowIcon }: { c: TextConfig; eyebrowIcon?: string | null }) {
  const H = c.headingTag;
  if (c.style === "card") {
    return (
      <div className="wrap relative">
        <div className="storybook-card mx-auto grid max-w-3xl justify-items-center gap-4 px-6 py-8 text-center sm:px-12 sm:py-10">
          {c.eyebrow && (
            <span className="flex items-center gap-2 text-sm font-bold uppercase tracking-[.22em] text-grain-700">
              <Sparkle className="h-3.5 w-3.5" color="#d4931a" /> {c.eyebrow} <Sparkle className="h-3.5 w-3.5" color="#d4931a" />
            </span>
          )}
          {c.heading && <H className="text-4xl leading-[1.05] text-ink sm:text-6xl">{c.heading}</H>}
          <MarkdownLite src={c.body} className="max-w-xl justify-items-center" pClass="text-lg font-semibold text-ink-soft" linkClass="font-bold text-leaf-700 underline" />
          <Buttons buttons={c.buttons} center />
        </div>
      </div>
    );
  }
  if (c.style === "princess") {
    // The millet princess with her animal friends; the text sits in the open space to her right
    // (below the picture on phones and tablets). The picture is a transparent PNG-style WebP, 1774×887.
    return (
      <div id={c.anchor || undefined} className="wrap relative scroll-mt-28">
        <div className="relative mx-auto max-w-6xl">
          {/* unoptimized: the resizer drops this picture's transparency, so the original file is served. */}
          <Image src="/world/princess-banner.webp" alt="" width={1774} height={887} unoptimized className="h-auto w-full select-none" />
          <div className="grid justify-items-center gap-4 px-2 pt-4 text-center lg:absolute lg:inset-y-[4%] lg:left-[45%] lg:right-[2%] lg:content-center lg:px-0 lg:pt-0 lg:pb-[14%] lg:text-left lg:justify-items-start">
            {c.eyebrow && (
              <span className="flex items-center gap-2 text-sm font-bold uppercase tracking-[.22em] text-grain-700">
                <Sparkle className="h-3.5 w-3.5" color="#d4931a" /> {c.eyebrow} <Sparkle className="h-3.5 w-3.5" color="#d4931a" />
              </span>
            )}
            {c.heading && <H className="text-4xl leading-[1.05] text-ink sm:text-5xl xl:text-6xl">{c.heading}</H>}
            <MarkdownLite src={c.body} className="max-w-xl" pClass="text-lg font-semibold text-ink-soft" linkClass="font-bold text-leaf-700 underline" />
            <div className="hidden lg:block"><Buttons buttons={c.buttons} /></div>
            <div className="lg:hidden"><Buttons buttons={c.buttons} center /></div>
          </div>
        </div>
      </div>
    );
  }
  if (c.style === "band") {
    const blocks = parseBlocks(c.body);
    return (
      <div className="relative overflow-hidden bg-leaf-800 text-white">
        <div className={`wrap grid items-center gap-10 py-16 sm:py-20 ${blocks.length ? "md:grid-cols-[.8fr_1.2fr] md:gap-16" : ""}`}>
          <div className="grid content-start gap-4">
            {c.eyebrow && <Eyebrow text={c.eyebrow} icon={eyebrowIcon} className="!text-grain-300" />}
            {c.heading && <H className="text-3xl leading-tight text-white sm:text-4xl">{c.heading}</H>}
            <span className="rule" aria-hidden />
            {c.imageUrl && (
              <div className="relative mt-2 aspect-[24/17] max-w-sm overflow-hidden rounded-[24px] ring-2 ring-grain-300/60">
                <SectionImage src={c.imageUrl} alt={c.imageAlt} sizes="384px" />
              </div>
            )}
            <Buttons buttons={c.buttons} />
          </div>
          {blocks.length > 0 && (
            <div className="grid gap-4">
              {blocks.map((b, i) =>
                b.kind === "ul" ? (
                  <ul key={i} className="grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-3">
                    {b.items.map((it, j) => {
                      const t = titledItem(it);
                      return (
                        <li key={j} className="grid content-start gap-1 border-l-2 border-grain-500 py-1 pl-4">
                          {t ? (
                            <>
                              <span className="font-display text-lg font-semibold leading-tight text-white">{t.title}</span>
                              {t.desc && <span className="text-sm text-white/70">{inline(t.desc, "underline")}</span>}
                            </>
                          ) : (
                            <span className="text-sm text-white/80">{inline(it, "underline")}</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p key={i} className="text-lg text-white/80">{inline(b.text, "font-bold text-grain-300 underline")}</p>
                ),
              )}
            </div>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="wrap">
      <div className="mx-auto grid max-w-2xl gap-4 text-center">
        {c.eyebrow && <span className="eyebrow">{c.eyebrow}</span>}
        {c.heading && <H className="text-3xl sm:text-4xl">{c.heading}</H>}
        {c.imageUrl && (
          <div className="relative mx-auto aspect-[16/9] w-full max-w-xl overflow-hidden rounded-[28px] ring-1 ring-grain-300">
            <SectionImage src={c.imageUrl} alt={c.imageAlt} sizes="(min-width: 640px) 576px, 100vw" />
          </div>
        )}
        <MarkdownLite src={c.body} className="text-left sm:text-center" pClass="text-lg text-ink-soft" linkClass="font-bold text-leaf-700 underline" />
        <Buttons buttons={c.buttons} center />
      </div>
    </div>
  );
}

/* ---------------- Join the Club ---------------- */

/**
 * `joinLabel` / `note` are passed in translated by the storefront (HomeSections); the admin preview,
 * which has no language context, gets the English defaults.
 */
export function NewsletterView({ c, joinLabel = "Join the Club", note = "Offers come by WhatsApp or SMS. Stop them any time." }: { c: NewsletterConfig; joinLabel?: string; note?: string }) {
  const sw = SWATCHES[c.bg];
  return (
    <div className="wrap">
      <div className={`relative grid justify-items-center gap-3 overflow-hidden rounded-md border border-line px-6 py-10 text-center sm:px-12 sm:py-14 ${sw.cls}`}>
        <Sparkle className="absolute left-6 top-6 h-6 w-6 animate-twinkle" color="#eab12f" />
        <Sparkle className="absolute bottom-8 right-8 h-8 w-8 animate-twinkle" color="#f2588f" />
        {c.eyebrow && <span className={`eyebrow ${sw.dark ? "!text-grain-300" : ""}`}>{c.eyebrow}</span>}
        {c.heading && <h2 className={`max-w-2xl text-3xl sm:text-4xl ${sw.dark ? "text-white" : ""}`}>{c.heading}</h2>}
        {c.text && <p className={`max-w-xl text-lg ${sw.dark ? "text-white/80" : "text-ink-soft"}`}>{c.text}</p>}
        <Link href="/login?next=/account" className={`${btnFor(c.bg)} mt-2 px-7 py-3.5 text-base`}>{c.buttonLabel || joinLabel}</Link>
        <p className={`text-xs font-semibold ${sw.dark ? "text-white/70" : "text-ink-soft"}`}>{note}</p>
      </div>
    </div>
  );
}

/** "Shop by need": round tiles (emoji or picture) linking to filtered product lists. */
export function NeedsView({ c, id }: { c: NeedsConfig; id?: string }) {
  return (
    <div className="wrap">
      <SectionHeading id={id} eyebrow={c.eyebrow} heading={c.heading} subtext={c.subtext} align="center" />
      <ul className="grid grid-cols-2 gap-5 sm:grid-cols-4">
        {c.tiles.map((tile, i) => (
          <li key={i}>
            <Link href={tile.link || "/c/all"} className="group grid justify-items-center gap-3 text-center">
              <span className={`relative grid aspect-square w-full max-w-[150px] place-items-center overflow-hidden rounded-full text-5xl ring-2 ring-line ring-offset-4 ring-offset-paper transition-transform group-hover:scale-105 ${SWATCHES[tile.bg as Swatch]?.cls ?? SWATCHES.cream.cls}`} aria-hidden>
                {tile.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={tile.imageUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                ) : (tile.emoji || "🌾")}
              </span>
              <span className="font-display text-lg font-semibold group-hover:text-leaf-700">{tile.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Instagram reels as cards that open the reel on Instagram. Nothing is loaded from Instagram on our page
 * (no tracking before consent, nothing to allow in the security policy).
 */
export function ReelsView({ c, id, watchLabel, followLabel }: { c: ReelsConfig; id?: string; watchLabel: string; followLabel: string }) {
  return (
    <div className="wrap">
      <SectionHeading id={id} eyebrow={c.eyebrow} heading={c.heading} subtext={c.subtext} />
      <ul className="-mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-4 sm:overflow-visible sm:px-0">
        {c.reels.map((r, i) => (
          <li key={i} className="w-48 shrink-0 snap-start sm:w-auto">
            <a href={r.url} target="_blank" rel="noopener noreferrer" className="group grid gap-2">
              <span className="relative grid aspect-[9/16] place-items-center overflow-hidden rounded-md bg-gradient-to-br from-[#f58529] via-[#dd2a7b] to-[#8134af] text-white">
                {r.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={r.imageUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                )}
                <span className="relative grid h-14 w-14 place-items-center rounded-full bg-black/45 text-2xl transition-transform group-hover:scale-110" aria-hidden>▶</span>
              </span>
              <span className="text-sm font-semibold leading-snug group-hover:text-leaf-700">{r.caption || watchLabel}</span>
            </a>
          </li>
        ))}
      </ul>
      {c.profileUrl && <a href={c.profileUrl} target="_blank" rel="noopener noreferrer" className="btn-ghost mt-5 inline-flex">{followLabel}</a>}
    </div>
  );
}
