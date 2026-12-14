"use client";

import { Sparkle } from "@/components/story/Scenery";
import { useT } from "@/i18n/client";

const TINTS = [
  "from-candy-100 via-grain-50 to-lilac-100",
  "from-mint-100 via-grain-50 to-sky-100",
  "from-sky-100 via-grain-50 to-candy-100",
  "from-lilac-100 via-grain-50 to-mint-100",
];

/** A box's picture, or a storybook gift-box drawing until one is uploaded. */
export function BoxArt({ name, image, boxSize, index = 0, className = "" }: { name: string; image: string | null; boxSize: number; index?: number; className?: string }) {
  const t = useT();
  if (image) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={image} alt={name} className={`aspect-[4/3] w-full rounded-[22px] object-cover ${className}`} />;
  }
  return (
    <div role="img" aria-label={name} className={`relative grid aspect-[4/3] w-full place-items-center overflow-hidden rounded-[22px] bg-gradient-to-br ${TINTS[index % TINTS.length]} ${className}`}>
      <Sparkle className="absolute left-[12%] top-[14%] h-5 w-5" color="#f2588f" />
      <Sparkle className="absolute right-[14%] top-[22%] h-4 w-4" color="#7cc4ff" />
      <Sparkle className="absolute bottom-[16%] left-[22%] h-3 w-3" color="#5fd6ad" />
      <div className="relative w-[46%]">
        <div className="mx-auto h-[18px] w-[108%] -translate-x-[4%] rounded-lg bg-[#c2502b] shadow-[0_4px_0_rgba(0,0,0,.12)]" />
        <div className="relative grid aspect-[5/4] place-items-center rounded-b-xl bg-grain-500 shadow-[0_14px_24px_-14px_rgba(58,39,23,.6)]">
          <span className="absolute inset-y-0 left-1/2 w-[14%] -translate-x-1/2 bg-[#c2502b]" />
          <span className="relative rounded-full bg-white px-3 py-1 font-display text-sm font-bold text-ink shadow">{t("boxes.packs", { count: boxSize })}</span>
        </div>
      </div>
    </div>
  );
}
