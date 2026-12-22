import Link from "next/link";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { pageGuard } from "../../(panel)/guard";
import { PrintButton } from "../PrintButton";
import { Barcode } from "@/components/Barcode";

export const metadata = { title: "Product barcodes" };

const MAX_LABELS = 480;

/**
 * Product barcode labels (Code 128 of the SKU) for packs and shelves, on A4 sticker
 * sheets of 3 × 8 (70 × 37 mm). With no quantities chosen it shows the picker.
 */
export default async function BarcodeLabels({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await pageGuard("orders");
  const sp = await searchParams;
  const variants = await db.variant.findMany({
    where: { isActive: true, product: { isActive: true } },
    orderBy: [{ product: { name: "asc" } }, { sortOrder: "asc" }],
    include: { product: { select: { name: true } } },
  });
  const wanted = variants
    .map((v) => ({ v, n: Math.max(0, Math.min(200, Math.floor(Number(sp[`q_${v.id}`]) || 0))) }))
    .filter((x) => x.n > 0);
  const labels = wanted.flatMap(({ v, n }) => Array.from({ length: n }, () => v)).slice(0, MAX_LABELS);

  if (labels.length === 0) {
    return (
      <div className="mx-auto grid max-w-2xl gap-4 p-4 sm:p-8">
        <Link href="/admin/pack" className="text-sm text-ink-soft hover:underline">← Pack orders</Link>
        <h1 className="text-2xl font-bold">Print product barcodes</h1>
        <p className="text-sm text-ink-soft">Each label carries the pack&apos;s SKU as a barcode, for scanning at the packing table. Prints on A4 sticker sheets of 24 (3 × 8, 70 × 37 mm).</p>
        <form className="card grid gap-3 p-5">
          <ul className="divide-y divide-line">
            {variants.map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <label htmlFor={`q_${v.id}`}>{v.product.name} <span className="text-ink-soft">· {v.label}</span><span className="block font-mono text-xs text-ink-faint">{v.sku}</span></label>
                <input id={`q_${v.id}`} name={`q_${v.id}`} type="number" min={0} max={200} placeholder="0" className="input tnum w-24" />
              </li>
            ))}
          </ul>
          <button className="btn-primary justify-self-start">Make labels</button>
        </form>
      </div>
    );
  }

  return (
    <div className="p-4 print:p-0">
      <style>{`@page { size: A4; margin: 13mm 0 0 0; }`}</style>
      <div className="mx-auto mb-4 flex max-w-[210mm] items-center justify-between print:hidden">
        <Link href="/admin/print/barcodes" className="text-sm text-ink-soft hover:underline">← Change labels</Link>
        <span className="text-sm text-ink-soft">{labels.length} label{labels.length === 1 ? "" : "s"}{labels.length === MAX_LABELS ? " (maximum)" : ""}</span>
        <PrintButton auto={false} />
      </div>
      <div className="mx-auto grid w-[210mm] grid-cols-3 bg-white">
        {labels.map((v, i) => (
          <div key={i} className="flex h-[37mm] flex-col items-center justify-center overflow-hidden border border-dashed border-line px-2 text-center print:border-0">
            <p className="w-full truncate text-[11px] font-semibold leading-tight">{v.product.name}</p>
            <p className="w-full truncate text-[10px] leading-tight">{v.label} · MRP {rupees(v.mrpPaise)}</p>
            <Barcode value={v.sku} height={40} className="mt-1 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
