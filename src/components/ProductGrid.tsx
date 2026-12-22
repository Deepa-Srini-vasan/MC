import Link from "next/link";
import { ProductCard } from "./ProductCard";
import { FilterSheet } from "./filters/FilterSheet";
import { SortSelect } from "./filters/SortSelect";
import { AGE_TAGS, PACK_BANDS, PRICE_BANDS, SORTS, TAG_LABELS, isAgeTag, parseTags, type CardProduct } from "@/lib/catalog/catalog";
import { getT } from "@/i18n/server";
import { milletLabel, packLabel, priceLabel, sortLabel, tagLabel } from "./catalogLabels";
import { FILTER_PREFIX, FILTER_VALUE_RE, attrFiltersFrom, filterParam } from "@/lib/catalog/attributeRules";
import type { AttributeFacet } from "@/lib/catalog/attributes";
import { TAG_ICONS } from "@/lib/catalog/categoryIcons";

/** Query params the listing understands. */
export const FILTER_KEYS = ["millet", "tag", "price", "pack", "rating", "stock", "combo", "offer", "sort"] as const;
/** Also custom attribute filters: f_<attribute key>=<choice code> (src/lib/catalog/attributes.ts). */
export type GridParams = Partial<Record<(typeof FILTER_KEYS)[number] | "q" | `${typeof FILTER_PREFIX}${string}`, string>>;

/** Picks the listing's params out of searchParams (drops unknown keys and arrays). */
export function gridParams(sp: Record<string, string | string[] | undefined>): GridParams {
  const out: GridParams = {};
  for (const k of [...FILTER_KEYS, "q"] as const) {
    const v = sp[k];
    if (typeof v === "string" && v) out[k] = v.slice(0, 120);
  }
  let n = 0;
  for (const [k, v] of Object.entries(sp)) {
    if (!k.startsWith(FILTER_PREFIX) || typeof v !== "string" || !FILTER_VALUE_RE.test(v) || !FILTER_VALUE_RE.test(k.slice(FILTER_PREFIX.length)) || ++n > 8) continue;
    out[k as `${typeof FILTER_PREFIX}${string}`] = v;
  }
  return out;
}

/** Turns URL params into listProducts filters. */
export function filtersFrom(p: GridParams) {
  return {
    millet: p.millet,
    tag: p.tag,
    combo: !!p.combo,
    offer: p.offer === "1",
    sort: p.sort,
    price: p.price && PRICE_BANDS[p.price] ? p.price : undefined,
    pack: p.pack && PACK_BANDS[p.pack] ? p.pack : undefined,
    rating: p.rating === "4" ? 4 : undefined,
    inStock: p.stock === "1",
    attrs: attrFiltersFrom(p),
  };
}

/**
 * Product listing with filters. Filters are plain links (URL-driven, server-rendered), so they are
 * shareable, work with the back button and without JavaScript. On phones they live in a sheet.
 */
export async function ProductGrid({
  products,
  basePath,
  params,
  millets,
  tags,
  attrFacets = [],
}: {
  products: CardProduct[];
  basePath: string;
  params: GridParams;
  millets: string[];
  tags: string[];
  /** Filterable custom attributes for this listing (attributeFacets). */
  attrFacets?: AttributeFacet[];
}) {
  const t = await getT();
  const link = (patch: GridParams) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...params, ...patch })) if (v) sp.set(k, v);
    const s = sp.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const selectedTags = parseTags(params.tag);
  const toggleTag = (t: string) => {
    // Age groups are pick-one (a product for adults isn't also one for toddlers); diet tags add up.
    const others = isAgeTag(t) ? selectedTags.filter((x) => !isAgeTag(x)) : selectedTags;
    const next = selectedTags.includes(t) ? selectedTags.filter((x) => x !== t) : [...others, t];
    return link({ tag: next.join(",") || undefined });
  };
  const dietTags = tags.filter((x) => !isAgeTag(x));
  const ageTags = AGE_TAGS.filter((x) => tags.includes(x));
  /** One option inside a filter dropdown: a round mark for pick-one groups, a square tick for pick-many. */
  const Opt = ({ href, active, multi, children }: { href: string; active: boolean; multi?: boolean; children: React.ReactNode }) => (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "true" : undefined}
      className={`flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors hover:bg-leaf-50 ${active ? "font-bold text-leaf-800" : "text-ink"}`}
    >
      <span aria-hidden className={`grid h-[18px] w-[18px] shrink-0 place-items-center border-2 transition-colors ${multi ? "rounded-[5px]" : "rounded-full"} ${active ? "border-leaf-700 bg-leaf-700" : "border-ink/25 bg-white"}`}>
        {active && (multi
          ? <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 6.2 5 8.5l4.5-5" /></svg>
          : <span className="h-1.5 w-1.5 rounded-full bg-white" />)}
      </span>
      {children}
    </Link>
  );

  // Selected filters as removable chips.
  const selected: { label: string; href: string }[] = [];
  if (params.millet) selected.push({ label: milletLabel(t, params.millet), href: link({ millet: undefined }) });
  for (const tag of selectedTags) selected.push({ label: tagLabel(t, tag, TAG_LABELS[tag]), href: toggleTag(tag) });
  if (params.price && PRICE_BANDS[params.price]) selected.push({ label: priceLabel(t, params.price, PRICE_BANDS[params.price].label), href: link({ price: undefined }) });
  if (params.pack && PACK_BANDS[params.pack]) selected.push({ label: packLabel(t, params.pack, PACK_BANDS[params.pack].label), href: link({ pack: undefined }) });
  if (params.rating === "4") selected.push({ label: t("catalog.grid.rating4"), href: link({ rating: undefined }) });
  if (params.stock === "1") selected.push({ label: t("catalog.grid.inStock"), href: link({ stock: undefined }) });
  if (params.combo) selected.push({ label: t("catalog.grid.combos"), href: link({ combo: undefined }) });
  if (params.offer === "1") selected.push({ label: t("catalog.grid.onOffer"), href: link({ offer: undefined }) });
  for (const f of attrFacets) {
    const code = params[filterParam(f.key) as keyof GridParams];
    const opt = code ? f.options.find((o) => o.code === code) : undefined;
    if (opt) selected.push({ label: f.type === "YES_NO" ? f.name : `${f.name}: ${opt.label}`, href: link({ [filterParam(f.key)]: undefined }) });
  }
  const noAttrs = Object.fromEntries(Object.keys(params).filter((k) => k.startsWith(FILTER_PREFIX)).map((k) => [k, undefined])) as GridParams;
  const clearAll = link({ millet: undefined, tag: undefined, price: undefined, pack: undefined, rating: undefined, stock: undefined, combo: undefined, offer: undefined, ...noAttrs });
  const countLabel = t("catalog.grid.count", { count: products.length });

  /**
   * A filter group as a <details> dropdown: a button in the bar on larger screens with its options in a
   * small floating panel, and an accordion section inside the bottom sheet on phones. Works without JS;
   * FilterSheet adds closing on outside click / Escape and keeps one panel open at a time.
   */
  const Group = ({ label, count, single, children }: { label: string; count: number; single?: boolean; children: React.ReactNode }) => (
    <details className="group/f border-b border-line last:border-0 md:relative md:border-0" data-single={single ? "" : undefined}>
      <summary
        className={`flex min-h-11 list-none items-center justify-between gap-2 py-3 font-bold md:min-h-10 md:justify-start md:rounded-full md:border md:px-4 md:py-2 md:text-sm md:transition-colors [&::-webkit-details-marker]:hidden ${
          count > 0 ? "md:border-leaf-700 md:bg-leaf-50 md:text-leaf-800" : "md:border-line md:bg-white md:text-ink md:hover:border-leaf-500 md:group-open/f:border-leaf-500"
        }`}
      >
        <span className="flex items-center gap-2">
          {label}
          {count > 0 && <span className="tnum grid h-5 min-w-5 place-items-center rounded-full bg-leaf-700 px-1 text-[11px] text-white">{count}</span>}
        </span>
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-ink-soft transition-transform group-open/f:rotate-180" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
      </summary>
      <div role="group" aria-label={label} className="grid gap-0.5 pb-3 md:absolute md:left-0 md:top-full md:z-30 md:mt-2 md:max-h-80 md:w-64 md:overflow-y-auto md:rounded-2xl md:border md:border-line md:bg-white md:p-2 md:shadow-[0_18px_40px_-16px_rgb(28_74_32/.35)]">
        {children}
      </div>
    </details>
  );
  const yesNo = attrFacets.filter((f) => f.type === "YES_NO");
  const moreCount = (params.rating === "4" ? 1 : 0) + (params.stock === "1" ? 1 : 0) + (params.combo ? 1 : 0) + (params.offer === "1" ? 1 : 0) + yesNo.filter((f) => params[filterParam(f.key) as keyof GridParams] === "yes").length;

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-y border-line py-3">
        <FilterSheet activeCount={selected.length} resultLabel={countLabel}>
          <div className="grid md:flex md:flex-wrap md:items-center md:gap-2">
            {millets.length > 0 && (
              <Group label={t("catalog.grid.millet")} count={params.millet ? 1 : 0} single>
                <Opt href={link({ millet: undefined })} active={!params.millet}>{t("catalog.grid.all")}</Opt>
                {millets.map((m) => <Opt key={m} href={link({ millet: params.millet === m ? undefined : m })} active={params.millet === m}>{milletLabel(t, m)}</Opt>)}
              </Group>
            )}
            {ageTags.length > 0 && (
              <Group label={t("catalog.grid.age")} count={selectedTags.filter(isAgeTag).length} single>
                {ageTags.map((tag) => <Opt key={tag} href={toggleTag(tag)} active={selectedTags.includes(tag)}>{tagLabel(t, tag, TAG_LABELS[tag])}</Opt>)}
              </Group>
            )}
            {dietTags.length > 0 && (
              <Group label={t("catalog.grid.diet")} count={selectedTags.filter((x) => !isAgeTag(x)).length}>
                {dietTags.map((tag) => <Opt key={tag} href={toggleTag(tag)} active={selectedTags.includes(tag)} multi>{TAG_ICONS[tag] && /* eslint-disable-line @next/next/no-img-element -- 24px icon, already small */ <img src={TAG_ICONS[tag]} alt="" className="-my-1 h-6 w-6 shrink-0 object-contain" />}{tagLabel(t, tag, TAG_LABELS[tag])}</Opt>)}
              </Group>
            )}
            {attrFacets.filter((f) => f.type !== "YES_NO").map((f) => {
              const pk = filterParam(f.key) as keyof GridParams;
              return (
                <Group key={f.key} label={f.name} count={params[pk] ? 1 : 0} single>
                  {f.options.map((o) => <Opt key={o.code} href={link({ [pk]: params[pk] === o.code ? undefined : o.code })} active={params[pk] === o.code}>{o.label}</Opt>)}
                </Group>
              );
            })}
            <Group label={t("catalog.grid.price")} count={params.price && PRICE_BANDS[params.price] ? 1 : 0} single>
              {Object.entries(PRICE_BANDS).map(([k, b]) => <Opt key={k} href={link({ price: params.price === k ? undefined : k })} active={params.price === k}>{priceLabel(t, k, b.label)}</Opt>)}
            </Group>
            <Group label={t("catalog.grid.packSize")} count={params.pack && PACK_BANDS[params.pack] ? 1 : 0} single>
              {Object.entries(PACK_BANDS).map(([k, b]) => <Opt key={k} href={link({ pack: params.pack === k ? undefined : k })} active={params.pack === k}>{packLabel(t, k, b.label)}</Opt>)}
            </Group>
            <Group label={t("catalog.grid.more")} count={moreCount}>
              <Opt href={link({ rating: params.rating === "4" ? undefined : "4" })} active={params.rating === "4"} multi>{t("catalog.grid.rating4")}</Opt>
              <Opt href={link({ stock: params.stock === "1" ? undefined : "1" })} active={params.stock === "1"} multi>{t("catalog.grid.inStockOnly")}</Opt>
              <Opt href={link({ combo: params.combo ? undefined : "1" })} active={!!params.combo} multi>{t("catalog.grid.combosOnly")}</Opt>
              <Opt href={link({ offer: params.offer === "1" ? undefined : "1" })} active={params.offer === "1"} multi>{t("catalog.grid.onOffer")}</Opt>
              {yesNo.map((f) => {
                const pk = filterParam(f.key) as keyof GridParams;
                return <Opt key={f.key} href={link({ [pk]: params[pk] ? undefined : "yes" })} active={params[pk] === "yes"} multi>{f.name}</Opt>;
              })}
            </Group>
          </div>
        </FilterSheet>
        <SortSelect action={basePath} params={params} value={params.sort ?? ""} options={SORTS.map((s) => ({ v: s.v, l: sortLabel(t, s.v, s.l) }))} />
      </div>

      <div className="flex flex-wrap items-center gap-2" aria-label={selected.length ? t("catalog.grid.selected") : undefined}>
        <span className="mr-1 text-sm text-ink-soft" role="status">{countLabel}</span>
        {selected.map((s) => (
          <Link key={s.label} href={s.href} scroll={false} className="pill gap-1.5 border border-leaf-200 bg-leaf-50 px-3 py-1.5 text-leaf-800 hover:border-leaf-500" aria-label={t("catalog.grid.removeFilter", { label: s.label })}>
            {s.label}<span aria-hidden className="text-base leading-none">×</span>
          </Link>
        ))}
        {selected.length > 0 && <Link href={clearAll} scroll={false} className="text-sm font-bold text-leaf-700 underline">{t("catalog.grid.clearAll")}</Link>}
      </div>

      {products.length ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {products.map((p) => <ProductCard key={p.id} p={p} />)}
        </div>
      ) : (
        <div className="card grid justify-items-center gap-3 p-10 text-center">
          <p className="font-semibold">{t("catalog.grid.noMatch")}</p>
          <Link href={clearAll} className="btn-ghost">{t("catalog.grid.clearFilters")}</Link>
        </div>
      )}
    </div>
  );
}
