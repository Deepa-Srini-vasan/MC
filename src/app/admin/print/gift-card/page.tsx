import Image from "next/image";
import Link from "next/link";
import { pageGuard } from "../../(panel)/guard";
import { PrintButton } from "../PrintButton";
import { parseIds } from "../orders";
import { db } from "@/lib/core/db";
import { Sparkle } from "@/components/story/Scenery";

export const metadata = { title: "Gift message cards" };

/** A6 message cards for gift orders, one per page, in the storybook look. Never shows prices. */
export default async function GiftCards({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageGuard("orders");
  const ids = parseIds(await searchParams);
  const rows = ids.length
    ? await db.order.findMany({
        where: { id: { in: ids }, OR: [{ giftWrap: true }, { giftMessage: { not: null } }, { giftFrom: { not: null } }] },
        select: { id: true, number: true, giftMessage: true, giftFrom: true, shipName: true },
      })
    : [];
  const byId = new Map(rows.map((o) => [o.id, o]));
  const cards = ids.map((id) => byId.get(id)).filter((o): o is (typeof rows)[number] => !!o);

  return (
    <div className="theme-organic min-h-screen p-4 sm:p-8 print:min-h-0 print:bg-white print:p-0">
      <style>{`@page { size: A6 portrait; margin: 0; } @media print { .gift-card { break-after: page; } .gift-card:last-child { break-after: auto; } }`}</style>
      <div className="mx-auto mb-6 flex max-w-md flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/admin/orders" className="text-sm text-ink-soft hover:underline">← Orders</Link>
        <span className="text-ink-soft">{cards.length} card{cards.length === 1 ? "" : "s"} · A6</span>
        {cards.length > 0 && <PrintButton />}
      </div>
      {cards.length === 0 && <p className="card mx-auto max-w-md p-6 text-center text-ink-soft">No gift orders found for this link.</p>}
      <div className="grid justify-center gap-8 print:block">
        {cards.map((o) => (
          <article
            key={o.id}
            className="gift-card relative mx-auto flex h-[148mm] w-[105mm] flex-col overflow-hidden bg-paper p-[7mm] shadow-lg print:shadow-none"
            aria-label={`Message card for ${o.number}`}
          >
            <div className="flex flex-1 flex-col items-center rounded-[18px] border-4 border-double border-grain-500 p-[6mm] text-center">
              <Sparkle className="absolute left-[11mm] top-[11mm] h-4 w-4" />
              <Sparkle className="absolute right-[12mm] top-[16mm] h-3 w-3" color="#f7cc6a" />
              <Sparkle className="absolute bottom-[14mm] left-[14mm] h-3 w-3" color="#f7cc6a" />
              <Image src="/brand/nutri-foodzee-logo.webp" alt="Nutri Foodzee" width={150} height={58} className="h-auto w-[30mm]" priority />
              <p className="mt-2 text-[9pt] font-bold uppercase tracking-[.24em] text-grain-700">A gift for you</p>
              <p className="mt-1 font-display text-[13pt] text-ink-soft">Dear {o.shipName.split(" ")[0]},</p>
              <div className="flex flex-1 items-center">
                <p className="whitespace-pre-line font-display text-[15pt] italic leading-snug text-ink">
                  {o.giftMessage || "Wishing you happy, healthy days ahead, with a little millet magic."}
                </p>
              </div>
              {o.giftFrom && <p className="font-display text-[13pt] text-leaf-800">With love, <b>{o.giftFrom}</b></p>}
              <p className="mt-3 text-[7pt] tracking-wide text-ink-faint">Nutri Foodzee · wholesome millet foods from Tiruchengode</p>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
