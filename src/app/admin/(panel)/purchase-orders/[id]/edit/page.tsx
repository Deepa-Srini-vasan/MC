import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { istInput, toRupeeInput } from "@/lib/inventory/purchasing";
import { pageGuard } from "../../../guard";
import { POEditor } from "../../POEditor";
import { editorData } from "../../editorData";

export const metadata = { title: "Edit purchase order" };

export default async function EditPO({ params }: { params: Promise<{ id: string }> }) {
  await pageGuard("inventory");
  const { id } = await params;
  const po = await db.purchaseOrder.findUnique({ where: { id }, include: { items: { orderBy: { id: "asc" } } } });
  if (!po) notFound();
  if (po.status !== "DRAFT") redirect(`/admin/purchase-orders/${id}`);
  const data = await editorData({ includeSupplierId: po.supplierId, includeVariantIds: po.items.map((i) => i.variantId).filter((v): v is string => !!v) });
  return (
    <div className="grid max-w-6xl gap-5">
      <div>
        <Link href={`/admin/purchase-orders/${id}`} className="text-sm text-ink-soft hover:underline">← {po.number}</Link>
        <h1 className="page-title">Edit {po.number}</h1>
      </div>
      <POEditor
        id={po.id}
        {...data}
        initial={{
          supplierId: po.supplierId,
          expectedAt: istInput(po.expectedAt),
          notes: po.notes ?? "",
          freight: po.freightPaise ? toRupeeInput(po.freightPaise) : "",
          lines: po.items.map((i) => ({
            variantId: i.variantId, description: i.variantId ? "" : i.description, unit: i.unit, qty: String(i.qty),
            unitCost: toRupeeInput(i.unitCostPaise), gstRatePct: i.gstRatePct, hsnCode: i.hsnCode ?? "",
          })),
        }}
      />
    </div>
  );
}
