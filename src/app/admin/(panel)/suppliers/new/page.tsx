import Link from "next/link";
import { GST_STATE_CODES } from "@/lib/gstin";
import { canHandleSupplierMoney } from "@/lib/purchasing";
import { pageGuard } from "../../guard";
import { SupplierForm } from "../SupplierForm";

export const metadata = { title: "Add supplier" };

export default async function NewSupplier() {
  const me = await pageGuard("inventory");
  return (
    <div className="grid max-w-3xl gap-5">
      <div>
        <Link href="/admin/suppliers" className="text-sm text-ink-soft hover:underline">← Suppliers</Link>
        <h1 className="text-2xl font-bold">Add supplier</h1>
      </div>
      <SupplierForm s={{ paymentDays: 30 }} states={Object.values(GST_STATE_CODES).sort()} canBank={canHandleSupplierMoney(me.role)} />
    </div>
  );
}
