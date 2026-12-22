"use client";

/* eslint-disable @typescript-eslint/no-explicit-any -- previews whatever is being typed; the server validates on save */
import { useEffect, useRef, useState } from "react";
import { BannerSlide, CoverBanner, NewsletterView, PanelBanner, SectionHeading, StoryBanner, TextView , NeedsView, ReelsView } from "@/components/home/SectionViews";
import { Countdown } from "@/components/promo/Countdown";
import { SECTION_SCHEMAS, SWATCHES, isSafeImage, type SectionType } from "@/lib/content/homeSectionTypes";

export type PreviewData = {
  type: SectionType;
  config: Record<string, any>;
  categories: { id: string; name: string }[];
  products: { id: string; name: string }[];
  offer: { label: string; endsAt: string; live: boolean } | null;
};

const WIDTH = 1100; // render at desktop width, then scale down to fit

function Placeholders({ n, label }: { n: number; label: string }) {
  return (
    <div className="grid grid-cols-4 gap-5">
      {Array.from({ length: Math.min(n, 8) }, (_, i) => (
        <div key={i} className="grid gap-2 rounded-[28px] border-2 border-line bg-white p-3">
          <div className="aspect-square rounded-[22px] bg-grain-50" />
          <div className="h-4 w-3/4 rounded bg-line" />
          <div className="h-3 w-1/2 rounded bg-line" />
          <div className="mt-2 h-9 rounded-full bg-leaf-700/80" />
        </div>
      ))}
      <p className="col-span-4 text-center text-sm font-semibold text-ink-soft">{label}</p>
    </div>
  );
}

/** Scaled-down live preview in the storefront's storybook theme. */
export function SectionPreview({ data }: { data: PreviewData }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.35);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setScale(e.contentRect.width / WIDTH));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Fill gaps the way the server would (defaults), and drop pictures that wouldn't be accepted.
  const blob = typeof data.config.imageUrl === "string" && data.config.imageUrl.startsWith("blob:");
  const parsed = SECTION_SCHEMAS[data.type].safeParse(blob ? { ...data.config, imageUrl: "" } : data.config);
  const c: any = parsed.success ? parsed.data : { ...data.config };
  if (blob) c.imageUrl = data.config.imageUrl;
  else if ("imageUrl" in c && !isSafeImage(c.imageUrl ?? "")) c.imageUrl = "";
  const t = data.type;

  let body: React.ReactNode;
  if (t === "BANNER") body = <div className="wrap">{c.layout === "cover" ? <CoverBanner c={c} /> : c.layout === "split" ? (c.bg === "none" ? <StoryBanner c={c} /> : <PanelBanner c={c} />) : <BannerSlide c={c} half={c.layout === "half"} />}</div>;
  else if (t === "TEXT") body = <TextView c={c} />;
  else if (t === "NEWSLETTER") body = <NewsletterView c={c} />;
  else if (t === "NEEDS") body = <NeedsView c={{ ...c, tiles: c.tiles ?? [] }} />;
  else if (t === "REELS") body = <ReelsView c={{ ...c, reels: c.reels ?? [] }} watchLabel="Watch on Instagram" followLabel="Follow us on Instagram" />;
  else if (t === "PRODUCTS") {
    body = (
      <div className="wrap">
        <SectionHeading eyebrow={c.eyebrow} heading={c.heading} subtext={c.subtext} seeAll={c.seeAllLabel && c.seeAllLink ? { label: c.seeAllLabel, link: c.seeAllLink } : null} />
        <Placeholders n={c.limit ?? 8} label={c.source === "picked" ? `${(c.productIds ?? []).length} picked products` : "Products appear here"} />
      </div>
    );
  } else if (t === "CATEGORIES") {
    const cats = (c.categoryIds?.length ? c.categoryIds.map((id: string) => data.categories.find((x) => x.id === id)).filter(Boolean) : data.categories) as { id: string; name: string }[];
    body = (
      <div className="wrap">
        <SectionHeading eyebrow={c.eyebrow} heading={c.heading} subtext={c.subtext} align="center" />
        <div className="grid grid-cols-6 gap-6">
          {cats.map((x) => (
            <div key={x.id} className="grid justify-items-center gap-3 text-center">
              {c.showImages && <span className="aspect-square w-full max-w-[150px] rounded-full bg-grain-100 ring-2 ring-grain-300 ring-offset-4 ring-offset-paper" />}
              <span className="font-display text-lg font-semibold">{x.name}</span>
            </div>
          ))}
        </div>
      </div>
    );
  } else if (t === "FLASH_SALE") {
    body = (
      <div className="wrap">
        <div className="rounded-[36px] bg-candy-100 p-8 ring-2 ring-candy-400/40">
          <div className="mb-6 flex items-end justify-between gap-5">
            <div className="grid gap-1">
              <span className="text-sm font-bold uppercase tracking-[.22em] text-[#b23a6a]">{c.eyebrow || "Flash sale"}</span>
              <h2 className="text-4xl">{c.heading || data.offer?.label || "Choose an offer"}</h2>
              {c.subtext && <p className="font-semibold text-ink-soft">{c.subtext}</p>}
            </div>
            {data.offer && <Countdown endsAt={data.offer.endsAt} variant="big" />}
          </div>
          <Placeholders n={4} label={data.offer && !data.offer.live ? "This offer isn’t live, so customers won’t see the section" : "The offer’s products appear here"} />
        </div>
      </div>
    );
  } else if (t === "TESTIMONIALS") {
    const sw = SWATCHES[(c.bg as keyof typeof SWATCHES) ?? "none"] ?? SWATCHES.none;
    const quotes = c.source === "manual" ? (c.quotes ?? []) : [{ quote: "A 4★ or 5★ review from a customer appears here.", name: "Customer" }, { quote: "Another happy parent.", name: "Customer" }, { quote: "And one more.", name: "Customer" }];
    body = (
      <div className="wrap">
        <div className={c.bg === "none" ? "" : `rounded-[36px] p-10 ${sw.cls}`}>
          <SectionHeading eyebrow={c.eyebrow} heading={c.heading} align="center" />
          <div className="grid grid-cols-3 gap-5">
            {quotes.slice(0, c.limit ?? 3).map((q: any, i: number) => (
              <figure key={i} className="grid gap-3 rounded-[28px] border-2 border-line bg-white p-6 text-ink">
                <p className="text-lg">“{q.quote || "…"}”</p>
                <figcaption className="text-sm font-bold text-ink-soft">{q.name || "A happy parent"}{q.place ? `, ${q.place}` : ""}</figcaption>
              </figure>
            ))}
          </div>
        </div>
      </div>
    );
  } else {
    body = (
      <div className="wrap">
        <SectionHeading eyebrow={c.eyebrow} heading={c.heading} seeAll={{ label: "All recipes", link: "/recipes" }} />
        <div className="grid grid-cols-3 gap-5">
          {Array.from({ length: Math.min(c.limit ?? 3, 6) }, (_, i) => (
            <div key={i} className="grid overflow-hidden rounded-[28px] border-2 border-line bg-white">
              <div className="aspect-[4/3] bg-grain-50" />
              <div className="grid gap-2 p-5"><div className="h-5 w-3/4 rounded bg-line" /><div className="h-3 w-full rounded bg-line" /></div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div ref={box} className="overflow-hidden rounded-2xl border border-line" aria-hidden>
      {/* inert: links and buttons in the preview can't be clicked or focused */}
      <div className="theme-organic pointer-events-none select-none py-8" style={{ width: WIDTH, zoom: scale }} inert>
        {body}
      </div>
    </div>
  );
}
