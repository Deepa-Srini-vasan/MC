import Link from "next/link";
import { db } from "@/lib/core/db";
import { listAttributes } from "@/lib/catalog/attributes";
import { ATTRIBUTE_TYPE_LABEL, isAttributeType, parseOptions } from "@/lib/catalog/attributeRules";
import { pageGuard } from "../guard";
import { ActionForm } from "../products/ActionForm";
import { deleteAttribute } from "../../attributeActions";
import { AttributeForm, NEW_ATTRIBUTE, type AttributeFormValues } from "./AttributeForm";

export const metadata = { title: "Product attributes" };

export default async function Attributes() {
  await pageGuard("products");
  const [attrs, categories, counts] = await Promise.all([
    listAttributes(),
    db.category.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
    db.productAttributeValue.groupBy({ by: ["attributeId"], _count: { _all: true } }),
  ]);
  const used = new Map(counts.map((c) => [c.attributeId, c._count._all]));
  const catName = new Map(categories.map((c) => [c.id, c.name]));

  return (
    <div className="grid max-w-4xl gap-5">
      <div>
        <h1 className="page-title">Product attributes</h1>
        <p className="text-sm text-ink-soft">
          Extra details your products share, such as cooking time, spice level or what they&apos;re good for. Fill them in on each product&apos;s page (under “Product details”).
          Shoppers see them in a Product details table and in Compare, and choice lists can be filters on category pages.
        </p>
      </div>

      {attrs.length === 0 && <p className="card p-6 text-center text-ink-soft">No attributes yet. Add the first one below.</p>}

      {attrs.map((a) => {
        const type = isAttributeType(a.type) ? a.type : "TEXT";
        const opts = parseOptions(a.options);
        const cats = a.categoryIds.split(",").filter(Boolean);
        const initial: AttributeFormValues = {
          id: a.id, name: a.name, nameTa: a.nameTa ?? "", nameHi: a.nameHi ?? "", type, unit: a.unit ?? "", unitTa: a.unitTa ?? "", unitHi: a.unitHi ?? "",
          options: opts, showOnProduct: a.showOnProduct, filterable: a.filterable, categoryIds: cats, sort: a.sort, inUse: used.get(a.id) ?? 0,
        };
        return (
          <details key={a.id} className="card p-5">
            <summary className="cursor-pointer">
              <span className="font-bold">{a.name}</span>
              <span className="ml-2 text-sm text-ink-soft">
                {ATTRIBUTE_TYPE_LABEL[type].label}{a.unit ? ` (${a.unit})` : ""}
                {opts.length ? ` · ${opts.map((o) => o.en).join(", ")}` : ""}
              </span>
              <span className="mt-1 flex flex-wrap gap-1.5 text-xs">
                <span className="pill bg-line text-ink-soft">{used.get(a.id) ?? 0} product{used.get(a.id) === 1 ? "" : "s"}</span>
                {a.showOnProduct ? <span className="pill bg-leaf-100 text-leaf-800">Shown to shoppers</span> : <span className="pill bg-line text-ink-soft">Staff only</span>}
                {a.filterable && <span className="pill bg-grain-100 text-grain-700">Store filter</span>}
                <span className="pill bg-line text-ink-soft">{cats.length ? cats.map((c) => catName.get(c) ?? "?").join(", ") : "All categories"}</span>
              </span>
            </summary>
            <div className="mt-4 grid gap-4">
              <AttributeForm initial={initial} categories={categories} />
              <ActionForm action={deleteAttribute} confirm={`Delete “${a.name}”? It will be removed from ${used.get(a.id) ?? 0} product(s). This can't be undone.`} className="grid gap-2 border-t border-line pt-4">
                <input type="hidden" name="id" value={a.id} />
                <button className="justify-self-start text-sm text-red-700 underline">Delete this attribute</button>
              </ActionForm>
            </div>
          </details>
        );
      })}

      <details className="card p-5" open={attrs.length === 0}>
        <summary className="cursor-pointer font-bold">Add an attribute</summary>
        <div className="mt-4"><AttributeForm initial={NEW_ATTRIBUTE} categories={categories} /></div>
      </details>
      <p className="text-sm text-ink-soft"><Link href="/admin/products" className="underline">← Products</Link></p>
    </div>
  );
}
