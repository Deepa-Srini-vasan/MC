import Link from "next/link";
import type { Metadata } from "next";
import { listProducts, catalogFacets, suggestSearch } from "@/lib/catalog/catalog";
import { ProductGrid, filtersFrom, gridParams } from "@/components/ProductGrid";
import { getLocale, getT } from "@/i18n/server";
import { attributeFacets } from "@/lib/catalog/attributes";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("catalog.search.title"), robots: { index: false } };
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, t] = await Promise.all([searchParams, getT()]);
  const params = gridParams(sp);
  const q = (params.q ?? "").trim().slice(0, 80);
  params.q = q || undefined;
  const filters = filtersFrom(params);
  const [facets, attrFacets] = await Promise.all([catalogFacets(), getLocale().then((l) => attributeFacets(null, l, t("product.page.yes")))]);
  let products = q ? await listProducts({ q, ...filters }) : [];
  // "Did you mean": only when the words themselves find nothing (not when filters narrowed it to zero).
  let suggestion: string | null = null;
  if (q && !products.length && !(await listProducts({ q })).length) {
    const guess = await suggestSearch(q);
    // Only offer the suggestion when it actually finds something; otherwise say plainly there's no match.
    const found = guess ? await listProducts({ q: guess, ...filters }) : [];
    if (guess && found.length) { suggestion = guess; products = found; }
  }
  return (
    <div className="wrap grid gap-6 py-10">
      <form action="/search" className="flex max-w-xl gap-2">
        <label htmlFor="sq" className="sr-only">{t("catalog.search.label")}</label>
        <input id="sq" name="q" defaultValue={q} className="input" placeholder={t("catalog.search.placeholder")} autoFocus={!q} />
        <button className="btn-primary">{t("catalog.search.button")}</button>
      </form>
      {q ? (
        <>
          <div className="grid gap-1">
            <h1 className="text-2xl font-bold">{t("catalog.search.resultsFor", { q: suggestion ?? q })}</h1>
            {suggestion && (
              <p className="text-ink-soft">
                {t("catalog.search.didYouMeanBefore", { q })}{" "}
                <Link href={`/search?q=${encodeURIComponent(suggestion)}`} className="font-bold text-leaf-700 underline">{suggestion}</Link>{" "}
                {t("catalog.search.didYouMeanAfter")}
              </p>
            )}
          </div>
          <ProductGrid products={products} basePath="/search" params={{ ...params, q: suggestion ?? q }} millets={facets.millets} tags={facets.tags} attrFacets={attrFacets} />
        </>
      ) : (
        <p className="text-ink-soft">{t("catalog.search.hint")}</p>
      )}
    </div>
  );
}
