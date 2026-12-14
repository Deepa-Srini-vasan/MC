"use client";

import { useT } from "@/i18n/client";
import { milletLabel } from "./catalogLabels";

/**
 * Pack illustration, used until real product photos are uploaded.
 * When product.imageUrl is set, the real photo is shown instead.
 * A client component (with translated labels) because it is drawn in both server pages and client widgets.
 */
export function ProductImage({
  name,
  color,
  imageUrl,
  label,
  className = "",
  compact = false,
  bare = false,
}: {
  name: string;
  color: string;
  imageUrl?: string | null;
  label?: string;
  className?: string;
  /** Thumbnail size: draws the pack without text. */
  compact?: boolean;
  /** No background tile, just the pack (for use on coloured bubbles). */
  bare?: boolean;
}) {
  const t = useT();
  const packLabel = t("card.image.pack", { name });
  if (imageUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={imageUrl} alt={name} className={`aspect-square w-full rounded-[4px] object-cover ${className}`} />;
  }
  if (compact) {
    return (
      <div role="img" aria-label={packLabel} className={`grid aspect-square w-full place-items-center rounded-[4px] bg-grain-50 ${className}`}>
        <span className="grid h-[72%] w-[56%] place-items-center rounded-[3px] font-display text-lg font-semibold text-white/90" style={{ background: color }}>
          {name.replace(/^\d+\s*/, "").charAt(0)}
        </span>
      </div>
    );
  }
  return (
    <div
      role="img"
      aria-label={packLabel}
      className={`relative flex aspect-square w-full items-center justify-center ${bare ? "" : "overflow-hidden rounded-[4px] bg-grain-50"} ${className}`}
    >
      {!bare && <span className="absolute bottom-[9%] h-[5%] w-[48%] rounded-[50%] bg-ink/10 blur-[3px]" />}
      <div
        className="relative flex h-[74%] w-[58%] flex-col justify-between overflow-hidden rounded-[5%] p-[8%] shadow-[0_16px_26px_-14px_rgba(20,30,50,.55)] [container-type:inline-size]"
        style={{ background: color }}
      >
        {/* a soft sheen down the left, like a printed pouch */}
        <span className="absolute inset-y-0 left-0 w-[22%] bg-gradient-to-r from-white/15 to-transparent" />
        <span className="absolute inset-x-[8%] top-[22%] h-px bg-white/35" />
        <span className="relative text-[8.5cqw] font-semibold uppercase leading-none tracking-[.18em] text-white/85">Nutri Foodzee</span>
        <span className="relative line-clamp-3 font-display text-[16cqw] font-semibold leading-[1.08] text-white">{name}</span>
        <span className="relative max-w-full self-start truncate whitespace-nowrap rounded-[1.5cqw] bg-white/90 px-[5cqw] py-[1.5cqw] text-[9cqw] font-semibold uppercase leading-tight tracking-[.06em] text-ink">
          {label ? milletLabel(t, label) : t("card.image.tagline")}
        </span>
      </div>
    </div>
  );
}
