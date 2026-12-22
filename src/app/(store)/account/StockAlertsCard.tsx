import { AccountIcon } from "@/lib/content/accountIcons";
import Link from "next/link";
import { db } from "@/lib/core/db";
import { CancelAlertButton } from "./CancelAlertButton";
import { getT } from "@/i18n/server";
import { localizeProducts } from "@/lib/core/translate";

/** Account page: packs the customer asked to be told about. Hidden when there are none. */
export async function StockAlertsCard({ phone }: { phone: string }) {
  const alerts = await db.stockAlert.findMany({
    where: { phone, notifiedAt: null },
    orderBy: { createdAt: "desc" },
    include: { variant: { select: { id: true, label: true, product: { select: { id: true, name: true, slug: true } } } } },
  });
  if (!alerts.length) return null;
  const t = await getT();
  const names = new Map((await localizeProducts(alerts.map((a) => a.variant.product))).map((p) => [p.id, p.name]));
  return (
    <section className="card grid gap-2 p-5" aria-labelledby="restock-h">
      <h2 id="restock-h" className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-ink-soft"><AccountIcon name="stock-alerts" className="h-6 w-6" />{t("account.alerts.title")}</h2>
      <p className="text-sm text-ink-soft">{t("account.alerts.note")}</p>
      <ul className="grid gap-2 text-sm">
        {alerts.map((a) => (
          <li key={a.id} className="flex items-center justify-between gap-2">
            <Link href={`/p/${a.variant.product.slug}`} className="min-w-0 hover:text-leaf-700">
              <b className="block truncate">{names.get(a.variant.product.id) ?? a.variant.product.name}</b>
              <span className="text-xs text-ink-soft">{a.variant.label}</span>
            </Link>
            <CancelAlertButton variantId={a.variant.id} name={`${names.get(a.variant.product.id) ?? a.variant.product.name} ${a.variant.label}`} />
          </li>
        ))}
      </ul>
    </section>
  );
}
