import Link from "next/link";
import { shownNutrition } from "@/lib/catalog/nutrition";
import { detailsFor } from "@/lib/catalog/attributes";
import type { Metadata } from "next";
import { db } from "@/lib/core/db";
import { visibleProductWhere, stockOf, ratingOf, TAG_LABELS } from "@/lib/catalog/catalog";
import { ProductImage } from "@/components/ProductImage";
import { AddToCartButton } from "@/components/AddToCartButton";
import { rupees } from "@/lib/core/money";
import { CompareRemove } from "@/components/compare/CompareRemove";
import { localizeProducts } from "@/lib/core/translate";
import { getT } from "@/i18n/server";
import { milletLabel, tagLabel } from "@/components/catalogLabels";

const NONE = "—";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("compare.page.title"), robots: { index: false, follow: true } };
}

type Nut = { label: string; value: string };
const num = (v: string) => {
  const m = v.replace(/,/g, "").match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
};
/** Rows where a "best" makes sense: higher is better, or lower is better. */
const NUT_RULE: { test: RegExp; better: "high" | "low" }[] = [
  { test: /protein/i, better: "high" },
  { test: /fib(re|er)/i, better: "high" },
  { test: /sugar/i, better: "low" },
  { test: /saturat/i, better: "low" },
  { test: /trans/i, better: "low" },
  { test: /^total fat$|^fat$/i, better: "low" },
  { test: /sodium|salt/i, better: "low" },
  { test: /cholesterol/i, better: "low" },
];

export default async function ComparePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, t] = await Promise.all([searchParams, getT()]);
  const raw = sp.ids;
  const slugs = [...new Set((Array.isArray(raw) ? raw.join(",") : raw ?? "").split(",").map((s) => s.trim()).filter((s) => /^[a-z0-9-]{1,120}$/.test(s)))].slice(0, 3);
  const found = slugs.length
    ? await db.product.findMany({
        where: { slug: { in: slugs }, ...visibleProductWhere() },
        include: {
          variants: { where: { isActive: true }, orderBy: { sortOrder: "asc" }, include: { batches: { where: { qtyOnHand: { gt: 0 }, recalledAt: null }, select: { qtyOnHand: true, expiryDate: true } } } },
          reviews: { where: { approved: true }, select: { rating: true } },
        },
      })
    : [];
  // Name, ingredients and allergens in the visitor's language (English where not translated).
  const rows = await localizeProducts(found);
  const bySlug = new Map(rows.map((r) => [r.slug, r]));
  const products = slugs.map((s) => bySlug.get(s)).filter((p): p is (typeof rows)[number] => !!p && p.variants.length > 0);

  const items = products.map((p) => {
    const v = p.variants.find((x) => stockOf(x) > 0) ?? p.variants[0];
    // Real label values only: placeholders show as "–" like a missing value (src/lib/catalog/nutrition.ts).
    const nutrition: Nut[] = shownNutrition(p.nutrition);
    return {
      p, v, inStock: stockOf(v) > 0, rating: ratingOf(p),
      per100: v.netGrams > 0 ? Math.round((v.pricePaise * 100) / v.netGrams) : null,
      nutrition: new Map(nutrition.map((n) => [n.label.trim().toLowerCase(), n])),
      nutritionOrder: nutrition.map((n) => n.label.trim()),
      tags: p.tags.split(",").map((t) => t.trim()).filter(Boolean),
    };
  });

  // Custom attributes ("Product details"), one row per attribute any compared product has, in the store's order.
  const details = await detailsFor(items.map((it) => it.p.id), t.locale, { yes: t("product.page.yes"), no: t("product.page.no") });
  const detailRows: { key: string; name: string }[] = [];
  for (const it of items) for (const d of details.get(it.p.id) ?? []) if (!detailRows.some((r) => r.key === d.key)) detailRows.push({ key: d.key, name: d.name });
  // Nutrition rows aligned by label, in the order they first appear.
  const nutLabels: string[] = [];
  for (const it of items) for (const l of it.nutritionOrder) if (!nutLabels.some((x) => x.toLowerCase() === l.toLowerCase())) nutLabels.push(l);

  const bestIdx = (vals: (number | null)[], better: "high" | "low") => {
    const nums = vals.filter((x): x is number => x != null);
    if (nums.length < 2) return new Set<number>();
    const target = better === "high" ? Math.max(...nums) : Math.min(...nums);
    if (nums.every((x) => x === target)) return new Set<number>();
    return new Set(vals.map((x, i) => (x === target ? i : -1)).filter((i) => i >= 0));
  };
  const bestPer100 = bestIdx(items.map((i) => i.per100), "low");
  const bestRating = bestIdx(items.map((i) => (i.rating ? Math.round(i.rating.avg * 10) / 10 : null)), "high");

  const Best = ({ label = t("compare.page.best") }: { label?: string }) => <span className="ml-1.5 inline-block rounded-full bg-mint-100 px-2 py-0.5 text-[11px] font-extrabold text-leaf-800">{label}</span>;
  const cell = (best: boolean) => `px-3 py-3 align-top ${best ? "bg-mint-100/50" : ""}`;
  const head = "sticky left-0 z-10 w-32 min-w-[8rem] bg-paper px-3 py-3 text-left align-top text-xs font-bold uppercase tracking-wide text-ink-soft sm:w-44";

  return (
    <div className="wrap grid gap-6 py-8 sm:py-10">
      <nav aria-label={t("compare.page.breadcrumb")} className="text-sm text-ink-soft">
        <Link href="/" className="hover:text-leaf-700">{t("common.home")}</Link> / <span className="text-ink">{t("compare.page.title")}</span>
      </nav>
      <h1 className="font-display text-3xl font-bold">{t("compare.page.title")}</h1>
      {items.length < 2 ? (
        <div className="card grid justify-items-center gap-3 p-10 text-center">
          <p className="font-semibold">{t("compare.page.empty")}</p>
          {items.length === 1 && <p className="text-sm text-ink-soft">{items[0].p.name}</p>}
          <Link href="/c/all" className="btn-primary">{t("compare.page.shop")}</Link>
        </div>
      ) : (
        <>
          <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
            <table className="w-full min-w-[560px] border-separate border-spacing-0 rounded-[24px] border-2 border-line bg-white text-sm">
              <caption className="sr-only">{t("compare.page.title")}</caption>
              <thead>
                <tr>
                  <th scope="col" className={`${head} rounded-tl-[22px]`}><span className="sr-only">{t("compare.page.product")}</span></th>
                  {items.map(({ p, v, inStock }) => (
                    <th key={p.id} scope="col" className="w-1/3 px-3 py-3 text-left align-top font-normal">
                      <div className="grid gap-2">
                        <div className="relative">
                          <Link href={`/p/${p.slug}`} tabIndex={-1} aria-hidden className="block max-w-[180px]">
                            <ProductImage name={p.name} color={p.imageColor} imageUrl={p.imageUrl} label={p.milletType ?? undefined} />
                          </Link>
                          <CompareRemove slug={p.slug} name={p.name} slugs={slugs} />
                        </div>
                        <Link href={`/p/${p.slug}`} className="font-display text-base font-bold leading-snug hover:text-leaf-700">{p.name}</Link>
                        {inStock ? (
                          <AddToCartButton variantId={v.id} className="btn-primary w-full !px-3 !py-2" info={{ name: p.name, variantLabel: v.label, pricePaise: v.pricePaise }} />
                        ) : (
                          <Link href={`/p/${p.slug}#notify`} className="btn-ghost w-full !px-3 !py-2">{t("common.outOfStock")}</Link>
                        )}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="[&>tr>*]:border-t [&>tr>*]:border-line">
                <tr>
                  <th scope="row" className={head}>{t("compare.page.price")}</th>
                  {items.map(({ p, v }) => (
                    <td key={p.id} className={cell(false)}>
                      <b className="tnum text-base">{rupees(v.pricePaise)}</b> <span className="text-xs text-ink-soft">· {v.label}</span>
                      {v.mrpPaise > v.pricePaise && <span className="tnum block text-xs text-ink-faint">{t("common.mrp")} <s>{rupees(v.mrpPaise)}</s></span>}
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row" className={head}>{t("compare.page.per100")}</th>
                  {items.map((it, i) => (
                    <td key={it.p.id} className={cell(bestPer100.has(i))}>
                      <span className="tnum font-semibold">{it.per100 != null ? rupees(it.per100, { decimals: true }) : NONE}</span>
                      {bestPer100.has(i) && <Best label={t("compare.page.bestValue")} />}
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row" className={head}>{t("compare.page.packs")}</th>
                  {items.map(({ p }) => (
                    <td key={p.id} className={cell(false)}>
                      <ul className="grid gap-0.5">
                        {p.variants.map((x) => <li key={x.id} className="tnum">{x.label} · {rupees(x.pricePaise)}{stockOf(x) > 0 ? "" : <span className="text-ink-faint"> ({t("common.outOfStock")})</span>}</li>)}
                      </ul>
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row" className={head}>{t("compare.page.millet")}</th>
                  {items.map(({ p }) => <td key={p.id} className={cell(false)}>{p.milletType ? milletLabel(t, p.milletType) : NONE}</td>)}
                </tr>
                <tr>
                  <th scope="row" className={head}>{t("compare.page.diet")}</th>
                  {items.map(({ p, tags }) => (
                    <td key={p.id} className={cell(false)}>
                      <ul className="flex flex-wrap gap-1">
                        {p.isVeg && <li className="pill border border-leaf-200 bg-leaf-50 text-leaf-700">{t("compare.page.vegetarian")}</li>}
                        {tags.map((tag) => <li key={tag} className="pill border border-leaf-200 bg-leaf-50 text-leaf-700">{tagLabel(t, tag, TAG_LABELS[tag])}</li>)}
                      </ul>
                      {!p.isVeg && !tags.length && NONE}
                    </td>
                  ))}
                </tr>
                {nutLabels.length > 0 && (
                  <tr>
                    <th scope="colgroup" colSpan={items.length + 1} className="bg-grain-50 px-3 py-2 text-left text-xs font-extrabold uppercase tracking-wide text-grain-700">{t("compare.page.nutrition")}</th>
                  </tr>
                )}
                {nutLabels.map((label) => {
                  const vals = items.map((it) => it.nutrition.get(label.toLowerCase()) ?? null);
                  const rule = NUT_RULE.find((r) => r.test.test(label.trim()));
                  const best = rule ? bestIdx(vals.map((v) => (v ? num(v.value) : null)), rule.better) : new Set<number>();
                  const sub = /^of which/i.test(label);
                  return (
                    <tr key={label}>
                      <th scope="row" className={`${head} !normal-case !tracking-normal !text-sm !font-semibold ${sub ? "!pl-6 !font-normal" : ""}`}>{label}</th>
                      {vals.map((v, i) => (
                        <td key={items[i].p.id} className={`${cell(best.has(i))} tnum`}>
                          {v?.value || NONE}{best.has(i) && <Best />}
                        </td>
                      ))}
                    </tr>
                  );
                })}
                <tr>
                  <th scope="row" className={head}>{t("compare.page.rating")}</th>
                  {items.map((it, i) => (
                    <td key={it.p.id} className={cell(bestRating.has(i))}>
                      {it.rating ? <><span className="text-grain-600" aria-hidden>★ </span><b className="tnum">{it.rating.avg.toFixed(1)}</b> <span className="text-xs text-ink-soft">({t("compare.page.reviews", { count: it.rating.count })})</span></> : <span className="text-ink-faint">{t("compare.page.noRating")}</span>}
                      {bestRating.has(i) && <Best />}
                    </td>
                  ))}
                </tr>
                {detailRows.map((r) => (
                  <tr key={r.key}>
                    <th scope="row" className={head}>{r.name}</th>
                    {items.map(({ p }) => <td key={p.id} className={cell(false)}>{details.get(p.id)?.find((d) => d.key === r.key)?.value ?? NONE}</td>)}
                  </tr>
                ))}
                <tr>
                  <th scope="row" className={head}>{t("compare.page.ingredients")}</th>
                  {items.map(({ p }) => <td key={p.id} className={`${cell(false)} text-ink-soft`}>{p.ingredients || NONE}</td>)}
                </tr>
                <tr>
                  <th scope="row" className={head}>{t("compare.page.allergens")}</th>
                  {items.map(({ p }) => <td key={p.id} className={cell(false)}>{p.allergens || NONE}</td>)}
                </tr>
                <tr>
                  <th scope="row" className={`${head} rounded-bl-[22px]`}>{t("compare.page.shelfLife")}</th>
                  {items.map(({ p }) => <td key={p.id} className={cell(false)}>{p.shelfLifeDays ? t("compare.page.months", { count: Math.round(p.shelfLifeDays / 30) }) : NONE}</td>)}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="text-xs text-ink-faint">{t("compare.page.note")}</p>
        </>
      )}
    </div>
  );
}
