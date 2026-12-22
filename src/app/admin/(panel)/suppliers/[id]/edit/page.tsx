import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { GST_STATE_CODES } from "@/lib/finance/gstin";
import { canHandleSupplierMoney } from "@/lib/inventory/purchasing";
import { pageGuard } from "../../../guard";
import { SupplierForm } from "../../SupplierForm";

export const metadata = { title: "Edit supplier" };

export default async function EditSupplier({ params }: { params: Promise<{ id: string }> }) {
  const me = await pageGuard("inventory");
  const { id } = await params;
  const s = await db.supplier.findUnique({ where: { id } });
  if (!s) notFound();
  const canBank = canHandleSupplierMoney(me.role);
  return (
    <div className="grid max-w-3xl gap-5">
      <div>
        <Link href={`/admin/suppliers/${s.id}`} className="text-sm text-ink-soft hover:underline">← {s.name}</Link>
        <h1 className="page-title">Edit supplier</h1>
      </div>
      {/* Bank details never reach the browser for staff who can't see them. */}
      <SupplierForm s={{ ...s, bankDetails: canBank ? s.bankDetails : null }} states={Object.values(GST_STATE_CODES).sort()} canBank={canBank} />
    </div>
  );
}
