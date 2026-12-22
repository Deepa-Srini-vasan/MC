import Link from "next/link";
import { db } from "@/lib/core/db";
import { requireApprovedBusiness, QUOTE_STATUS } from "@/lib/b2b/b2b";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("b2b.meta.quotes") };
}

export default async function Quotes() {
  const b = await requireApprovedBusiness();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const quotes = await db.quote.findMany({ where: { businessId: b.id }, orderBy: { createdAt: "desc" }, include: { _count: { select: { items: true } } } });
  return (
    <div className="grid gap-4">
      <p className="text-sm text-ink-soft">{t("b2b.quotes.intro")}</p>
      <ul className="grid gap-3">
        {quotes.map((q) => (
          <li key={q.id}>
            <Link href={`/b2b/quotes/${q.number}`} className="card flex flex-wrap items-center justify-between gap-3 p-4 hover:border-leaf-500">
              <span><b>{q.number}</b><span className="block text-xs text-ink-soft">{formatDate(q.createdAt, locale)} · {t("b2b.quotes.products", { count: q._count.items })}</span></span>
              <span className={`pill ${q.status === "SENT" ? "bg-grain-500 text-ink" : "bg-leaf-100 text-leaf-800"}`}>{t.dyn(`b2b.quotes.status.${q.status}`, undefined, QUOTE_STATUS[q.status] ?? q.status)}</span>
            </Link>
          </li>
        ))}
        {quotes.length === 0 && <li className="card p-6 text-sm text-ink-soft">{t("b2b.quotes.none")}</li>}
      </ul>
    </div>
  );
}
