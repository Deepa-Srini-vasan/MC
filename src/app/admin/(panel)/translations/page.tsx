import Link from "next/link";
import { pageGuard } from "../guard";
import { completeness, isTrKind, loadItems, TR_KINDS, TR_LOCALES, TR_TAB_LABEL, type TrKind } from "./spec";

export const metadata = { title: "Translations" };

/** Admin → Translations: how much of each product / category / recipe is in Tamil and Hindi. */
export default async function Translations({ searchParams }: { searchParams: Promise<{ tab?: string; show?: string }> }) {
  await pageGuard("products");
  const sp = await searchParams;
  const tab: TrKind = isTrKind(sp.tab) ? sp.tab : "products";
  const onlyMissing = sp.show === "missing";
  const all = await loadItems(tab);
  const rows = all.map((it) => ({ it, c: Object.fromEntries(TR_LOCALES.map((l) => [l.code, completeness(tab, it, l.code)])) as Record<string, { done: number; total: number }> }));
  const shown = onlyMissing ? rows.filter((r) => Object.values(r.c).some((c) => c.done < c.total)) : rows;
  const totals = TR_LOCALES.map((l) => ({ ...l, done: rows.filter((r) => r.c[l.code].total > 0 && r.c[l.code].done === r.c[l.code].total).length }));

  return (
    <div className="grid max-w-5xl gap-5">
      <div>
        <h1 className="page-title">Translations <span className="font-semibold text-ink-soft">(தமிழ் / हिन्दी)</span></h1>
        <p className="max-w-3xl text-sm text-ink-soft">
          Tamil and Hindi text for the storefront at <span className="font-mono">/ta</span> and <span className="font-mono">/hi</span>. Any field left empty shows the English text.
          Product names normally stay in English. Draft translations should be checked by a native speaker before launch.
        </p>
      </div>

      <nav aria-label="What to translate" className="flex flex-wrap gap-2">
        {TR_KINDS.map((k) => (
          <Link key={k} href={`/admin/translations?tab=${k}`} aria-current={k === tab ? "page" : undefined} className={`pill border px-4 py-1.5 text-sm ${k === tab ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white"}`}>
            {TR_TAB_LABEL[k]}
          </Link>
        ))}
        <Link href={`/admin/translations?tab=${tab}${onlyMissing ? "" : "&show=missing"}`} className="pill ml-auto border border-line bg-white px-4 py-1.5 text-sm">
          {onlyMissing ? "Show all" : "Only unfinished"}
        </Link>
      </nav>

      <div className="card grid gap-1 p-4 text-sm sm:flex sm:gap-6">
        {totals.map((t) => (
          <p key={t.code}><span className="font-bold">{t.native}</span> <span className="tnum">{t.done}/{rows.length}</span> {TR_TAB_LABEL[tab].toLowerCase()} fully translated</p>
        ))}
      </div>

      <div className="card overflow-x-auto p-0">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="text-left text-xs text-ink-soft">
            <tr className="border-b border-line">
              <th className="px-4 py-3">{TR_TAB_LABEL[tab].replace(/s$/, "")}</th>
              {TR_LOCALES.map((l) => <th key={l.code} className="px-4 py-3">{l.label} ({l.native})</th>)}
              <th className="px-4 py-3 text-right"><span className="sr-only">Edit</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ it, c }) => (
              <tr key={it.id} className="border-b border-line last:border-0">
                <td className="px-4 py-3">
                  <Link href={`/admin/translations/${tab}/${it.id}`} className="font-semibold hover:underline">{it.title}</Link>
                  <span className="block font-mono text-xs text-ink-soft">{it.slug}</span>
                </td>
                {TR_LOCALES.map((l) => {
                  const { done, total } = c[l.code];
                  const full = total > 0 && done === total;
                  return (
                    <td key={l.code} className="whitespace-nowrap px-4 py-3">
                      <span className={`pill tnum ${full ? "bg-leaf-50 text-leaf-800" : done ? "bg-grain-50 text-grain-700" : "bg-red-50 text-red-800"}`}>
                        {l.code} {done}/{total} fields
                      </span>
                    </td>
                  );
                })}
                <td className="px-4 py-3 text-right">
                  <Link href={`/admin/translations/${tab}/${it.id}`} className="btn-ghost !px-4 !py-1.5">Edit</Link>
                </td>
              </tr>
            ))}
            {!shown.length && (
              <tr><td colSpan={4} className="px-4 py-8 text-center text-ink-soft">{onlyMissing ? "Everything here is translated." : "Nothing to translate yet."}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
