"use client";

import { useRouter } from "next/navigation";
import { useCompare } from "./compareStore";
import { useT } from "@/i18n/client";

/** Removes one product from the comparison: from the saved list and from the page's address. */
export function CompareRemove({ slug, name, slugs }: { slug: string; name: string; slugs: string[] }) {
  const { remove } = useCompare();
  const router = useRouter();
  const t = useT();
  return (
    <button
      type="button"
      onClick={() => {
        remove(slug);
        const rest = slugs.filter((s) => s !== slug);
        router.replace(rest.length ? `/compare?ids=${rest.join(",")}` : "/compare");
      }}
      className="absolute left-1 top-1 grid h-9 w-9 place-items-center rounded-full bg-white text-xl leading-none shadow ring-1 ring-line hover:text-[#c2502b]"
      aria-label={t("compare.removeFromPage", { name })}
    >
      ×
    </button>
  );
}
