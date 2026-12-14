import Link from "next/link";
import { pageGuard } from "../../guard";
import { POEditor } from "../POEditor";
import { editorData } from "../editorData";

export const metadata = { title: "New purchase order" };

export default async function NewPO({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageGuard("inventory");
  const sp = await searchParams;
  const supplierId = typeof sp.supplier === "string" ? sp.supplier : "";
  const data = await editorData();
  return (
    <div className="grid max-w-6xl gap-5">
      <div>
        <Link href="/admin/purchase-orders" className="text-sm text-ink-soft hover:underline">← Purchase orders</Link>
        <h1 className="text-2xl font-bold">New purchase order</h1>
        <p className="text-sm text-ink-soft">Rates are before GST. Pack sizes start at their last purchase cost.</p>
      </div>
      {data.suppliers.length === 0 ? (
        <p className="card p-6 text-center text-ink-soft">Add a supplier first. <Link href="/admin/suppliers/new" className="text-leaf-700 underline">Add supplier</Link></p>
      ) : (
        <POEditor
          {...data}
          initial={{ supplierId: data.suppliers.some((s) => s.id === supplierId) ? supplierId : "", expectedAt: "", notes: "", freight: "", lines: [] }}
        />
      )}
    </div>
  );
}
