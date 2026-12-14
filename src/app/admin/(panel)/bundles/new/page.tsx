import Link from "next/link";
import { pageGuard } from "../../guard";
import { BundleForm } from "../BundleForm";
import { bundleFormOptions } from "../data";

export const metadata = { title: "New box" };

export default async function NewBundle() {
  await pageGuard("products");
  const options = await bundleFormOptions();
  return (
    <div className="grid max-w-4xl gap-6">
      <div>
        <Link href="/admin/bundles" className="text-sm text-leaf-700 underline">← All boxes</Link>
        <h1 className="text-2xl font-bold">New box</h1>
      </div>
      <BundleForm
        options={options}
        initial={{ name: "", slug: "", description: "", image: null, pricing: "FIXED_PRICE", value: 0, boxSize: 5, maxPerItem: 0, categoryIds: [], productIds: [], startsAt: "", endsAt: "", isActive: false, sortOrder: 0 }}
      />
    </div>
  );
}
