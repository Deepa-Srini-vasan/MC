import Link from "next/link";
import { ProductImage } from "@/components/ProductImage";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { liveTracking } from "@/lib/orders/liveTracking";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";

type TrackListOrder = Parameters<typeof liveTracking>[0] & {
  id: string;
  number: string;
  createdAt: Date;
  items: { id: string; productName: string; qty: number; variant: { product: { imageColor: string; imageUrl: string | null } } }[];
};

/** Pictures shown per order; the rest are counted. */
const MAX_PICTURES = 3;

/** The visitor's orders on the Track page, by what was bought. A tap on one opens its live tracking. */
export async function TrackOrderList({ orders }: { orders: TrackListOrder[] }) {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  return (
    <section className="grid gap-3" aria-labelledby="track-yours">
      <div>
        <h2 id="track-yours" className="text-xl font-bold">{t("order.track.yours")}</h2>
        <p className="text-sm text-ink-soft">{t("order.track.tapHint")}</p>
      </div>
      <ul className="grid gap-3">
        {orders.map((o) => {
          const live = liveTracking(o);
          const more = o.items.length - MAX_PICTURES;
          return (
            <li key={o.id}>
              <Link href={`/track?number=${o.number}`} className="card grid gap-3 p-4 transition hover:ring-2 hover:ring-leaf-500">
                <span className="flex items-center gap-2">
                  {o.items.slice(0, MAX_PICTURES).map((i) => (
                    <span key={i.id} aria-hidden className="block w-16 shrink-0 overflow-hidden rounded-xl">
                      <ProductImage name={i.productName} color={i.variant.product.imageColor} imageUrl={i.variant.product.imageUrl} compact />
                    </span>
                  ))}
                  {more > 0 && <span className="text-sm font-semibold text-ink-soft">{t("order.track.more", { n: more })}</span>}
                  <span aria-hidden className="ml-auto text-2xl leading-none text-leaf-700">›</span>
                </span>
                <span className="grid min-w-0 gap-1">
                  <span className="line-clamp-2 break-words font-semibold">{o.items.map((i) => `${i.productName} × ${i.qty}`).join(", ")}</span>
                  <span className={`text-sm font-semibold ${live ? "text-leaf-800" : "text-ink-soft"}`}>
                    {live ? t(`order.live.${live.headline}`) : t.dyn(`order.status.${o.status}`, undefined, ORDER_STATUS_LABEL[o.status] ?? o.status)}
                  </span>
                  <span className="text-xs text-ink-soft">{o.number} · {formatDate(o.createdAt, locale)}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
