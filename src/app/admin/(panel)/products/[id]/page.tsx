import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { saveVariant, saveVariantB2B } from "../../../actions";
import { TIERS, tierUnitPrice } from "@/lib/b2b/b2b";
import { getSettings } from "@/lib/core/settings";
import { pageGuard } from "../../guard";
import { ProductForm } from "./ProductForm";
import { ActionForm } from "../ActionForm";
import { CatalogPanel } from "./CatalogPanel";
import { ScheduleBadges } from "../ScheduleBadges";
import { isProductVisible, scheduleState } from "@/lib/catalog/catalog";
import { deleteVariant, saveProductPairings } from "../../../catalogActions";
import { oftenBoughtWith } from "@/lib/catalog/recommendations";
import { attributesForProduct } from "@/lib/catalog/attributes";
import { AttributeFields } from "./AttributeFields";
import { pickerAssets } from "@/lib/content/media";
import { treeOrder } from "@/lib/catalog/categoryTree";
import { currentUser } from "@/lib/auth/auth";
import { ChangeRequestCard } from "../ChangeRequestCard";
import { VideosCard } from "./VideosCard";
import { categoryNames, loadChangeRows } from "../changeRows";

export default async function EditProduct({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ copied?: string }> }) {
  await pageGuard("products");
  const { id } = await params;
  const { copied } = await searchParams;
  const [categories, product] = await Promise.all([
    db.category.findMany({ orderBy: { sortOrder: "asc" } }),
    id === "new"
      ? null
      : db.product.findUnique({
          where: { id },
          include: {
            variants: {
              orderBy: { sortOrder: "asc" },
              include: { tierPrices: true, _count: { select: { orderItems: true, batches: true, quoteItems: true, subscriptionItems: true } } },
            },
            _count: { select: { wishlistedBy: true } },
            pairings: { orderBy: { sort: "asc" }, select: { pairedProductId: true } },
          },
        }),
  ]);
  const settings = await getSettings();
  if (id !== "new" && !product) notFound();
  // "Goes well with": every other non-combo product to choose from, and what customers actually buy with this one.
  const [pairOptions, boughtWith] = product
    ? await Promise.all([
        db.product.findMany({ where: { isCombo: false, NOT: { id: product.id } }, orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } }),
        oftenBoughtWith(product.id).catch(() => []),
      ])
    : [[], []];
  const attrRows = product ? await attributesForProduct(product.id, product.categoryId) : [];
  // Product approval: open requests, plus the latest rejection so the person who asked sees why.
  const [me, changeRows, catNames] = product
    ? await Promise.all([currentUser(), loadChangeRows({ productId: product.id, OR: [{ status: "PENDING" }, { status: "REJECTED", decidedAt: { gte: new Date(Date.now() - 14 * 86_400_000) } }] }, 10), categoryNames()])
    : [null, [], {}];
  return (
    <div className="grid max-w-4xl gap-6">
      <div>
        <Link href="/admin/products" className="text-sm text-ink-soft hover:underline">← Products</Link>
        <h1 className="page-title">{product ? product.name : "New product"}</h1>
        {product && (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <ScheduleBadges p={product} />
            {isProductVisible(product)
              ? <Link href={`/p/${product.slug}`} target="_blank" className="text-leaf-700 underline">View in store ↗</Link>
              : <Link href={`/p/${product.slug}?preview=1`} target="_blank" className="text-leaf-700 underline">Preview page (staff only) ↗</Link>}
            <span className="pill bg-grain-50 text-grain-700" title="Customers who saved this product: useful for back-in-stock messages">♥ In {product._count.wishlistedBy} {product._count.wishlistedBy === 1 ? "wishlist" : "wishlists"}</span>
          </p>
        )}
      </div>
      {changeRows.length > 0 && (
        <section aria-labelledby="chg-h" className="grid gap-3">
          <h2 id="chg-h" className="font-bold">Change requests</h2>
          <p className="-mt-2 text-sm text-ink-soft">The store shows the current version until an admin approves. Rejected requests stay here for 14 days.</p>
          {changeRows.map((c) => <ChangeRequestCard key={c.id} c={c} me={me?.phone ?? ""} isAdmin={me?.role === "ADMIN"} categories={catNames} showProduct={false} />)}
        </section>
      )}
      {copied && product && (
        <p role="status" className="rounded-lg bg-grain-50 px-3 py-2 text-sm text-ink">
          This is a hidden copy. Check the name, slug and SKUs, then make it live when it&apos;s ready.
        </p>
      )}
      {product && (
        <CatalogPanel
          product={{ id: product.id, name: product.name, imageUrl: product.imageUrl, imageColor: product.imageColor, isActive: product.isActive }}
          orderLines={product.variants.reduce((s, v) => s + v._count.orderItems + v._count.quoteItems + v._count.subscriptionItems, 0)}
          batches={product.variants.reduce((s, v) => s + v._count.batches, 0)}
          schedule={(() => { const st = scheduleState(product); return st === "scheduled" || st === "ended" ? st : null; })()}
          library={await pickerAssets()}
        />
      )}
      <ProductForm categories={treeOrder(categories).map((c) => ({ id: c.id, name: c.depth ? `— ${c.name}` : c.name }))} product={product} />
      {product && <AttributeFields productId={product.id} rows={attrRows} />}
      {product && <VideosCard productId={product.id} isAdmin={me?.role === "ADMIN"} color={product.imageColor} />}
      {product && (
        <section className="card grid gap-4 p-5">
          <div>
            <h2 className="font-bold">Goes well with</h2>
            <p className="text-xs text-ink-soft">
              Up to 4 products to suggest with this one in “Frequently bought together” on its page and in cart suggestions. Products customers really buy together come first, then your picks, then best-sellers from the same category. Hidden, out-of-stock and combo products are never shown.
            </p>
          </div>
          <p className="text-sm">
            <b>Often bought with:</b>{" "}
            {boughtWith.length
              ? boughtWith.map((b, i) => (
                  <span key={b.id}>{i > 0 && ", "}<Link href={`/admin/products/${b.id}`} className="underline">{b.name}</Link> <span className="tnum text-ink-soft">({b.orders} {b.orders === 1 ? "order" : "orders"})</span></span>
                ))
              : <span className="text-ink-soft">no shared orders yet</span>}
            <span className="block text-xs text-ink-faint">Orders in the last 180 days, not cancelled. Updated hourly. Suggested on the store from 2 shared orders up.</span>
          </p>
          <ActionForm action={saveProductPairings} className="grid gap-3">
            <input type="hidden" name="id" value={product.id} />
            <div className="grid gap-2 sm:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i}>
                  <label className="label" htmlFor={`pick${i}`}>Pick {i + 1}</label>
                  <select id={`pick${i}`} name={`pick${i}`} defaultValue={product.pairings[i]?.pairedProductId ?? ""} className="input">
                    <option value="">None</option>
                    {pairOptions.map((o) => <option key={o.id} value={o.id}>{o.name}{o.isActive ? "" : " (hidden)"}</option>)}
                  </select>
                </div>
              ))}
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="pairingsOnly" defaultChecked={product.pairingsOnly} className="mt-0.5 accent-leaf-700" />
              <span><b>Use only my picks</b> <span className="text-ink-soft">(never add computed suggestions or best-sellers for this product; with no picks, it shows none)</span></span>
            </label>
            <button className="btn-ghost justify-self-start">Save picks</button>
          </ActionForm>
        </section>
      )}
      {product && (
        <section className="card grid gap-4 p-5">
          <h2 className="font-bold">Pack sizes & prices</h2>
          <p className="text-xs text-ink-soft">Prices in rupees, inclusive of GST. Net g = weight of the food inside; Ship g = weight of the packed parcel (used for courier charges). Stock is managed per batch on the Inventory page.</p>
          {[...product.variants, null].map((v) => {
            const k = v?.id ?? "new";
            const used = v ? v._count.orderItems + v._count.batches + v._count.quoteItems + v._count.subscriptionItems : 0;
            return (
              <div key={k} className="grid gap-2 rounded-lg border border-line p-3">
                <ActionForm action={saveVariant} reset={!v} messageClassName="sm:col-span-full" className="grid items-end gap-2 sm:grid-cols-[2fr_1.2fr_1fr_1fr_1fr_1fr_auto_auto]">
                  <input type="hidden" name="productId" value={product.id} />
                  {v && <input type="hidden" name="id" value={v.id} />}
                  <div><label className="label" htmlFor={`label-${k}`}>Label</label><input id={`label-${k}`} name="label" defaultValue={v?.label} className="input" placeholder="Pack of 1 – 200 g" required /></div>
                  <div><label className="label" htmlFor={`sku-${k}`}>SKU</label><input id={`sku-${k}`} name="sku" defaultValue={v?.sku} className="input font-mono" required /></div>
                  <div><label className="label" htmlFor={`net-${k}`} title="Weight of the food inside, as printed on the pack">Net g</label><input id={`net-${k}`} name="netGrams" type="number" min={1} defaultValue={v?.netGrams} className="input" required /></div>
                  <div><label className="label" htmlFor={`ship-${k}`} title="Weight of the packed parcel, used for courier charges">Ship g</label><input id={`ship-${k}`} name="weightGrams" type="number" min={1} defaultValue={v?.weightGrams} className="input" required /></div>
                  <div><label className="label" htmlFor={`mrp-${k}`}>MRP ₹</label><input id={`mrp-${k}`} name="mrp" type="number" step="0.01" min={0} defaultValue={v ? v.mrpPaise / 100 : undefined} className="input" required /></div>
                  <div><label className="label" htmlFor={`price-${k}`}>Price ₹</label><input id={`price-${k}`} name="price" type="number" step="0.01" min={0} defaultValue={v ? v.pricePaise / 100 : undefined} className="input" required /></div>
                  <label className="flex items-center gap-1.5 pb-2.5 text-sm"><input key={String(v?.isActive)} type="checkbox" name="isActive" defaultChecked={v?.isActive ?? true} className="accent-leaf-700" />Live</label>
                  <button className={v ? "btn-ghost" : "btn-primary"}>{v ? "Save" : "Add"}</button>
                </ActionForm>
                {v && (
                  <ActionForm
                    action={deleteVariant}
                    confirm={used ? `${v.label} has orders or stock batches, so it can't be deleted. Switch it off instead?` : `Delete the pack size “${v.label}” (${v.sku})? This can't be undone.`}
                    className="flex flex-wrap items-center gap-2 text-xs"
                  >
                    <input type="hidden" name="id" value={v.id} />
                    {used ? (
                      v.isActive ? <button className="text-red-700 underline">Switch off (has orders or stock, can&apos;t delete)</button> : <span className="text-ink-soft">Switched off · kept because it has orders or stock</span>
                    ) : (
                      <button className="text-red-700 underline">Delete pack size</button>
                    )}
                  </ActionForm>
                )}
              </div>
            );
          })}
        </section>
      )}
      {product && product.variants.length > 0 && (
        <section className="card grid gap-4 p-5">
          <div>
            <h2 className="font-bold">Business (B2B) pricing</h2>
            <p className="text-xs text-ink-soft">Price per unit in rupees, GST inclusive. Leave a tier blank to use the default discount from Settings (shown as the placeholder).</p>
          </div>
          {product.variants.map((v) => (
            <form key={v.id} action={saveVariantB2B} className="grid items-end gap-2 rounded-lg border border-line p-3 sm:grid-cols-[1.4fr_repeat(6,1fr)_auto]">
              <input type="hidden" name="variantId" value={v.id} />
              <input type="hidden" name="productId" value={product.id} />
              <div className="text-sm"><b>{v.label}</b><span className="block text-xs text-ink-faint">Retail {(v.pricePaise / 100).toFixed(2)}</span></div>
              <div><label className="label">Case of</label><input name="casePack" type="number" min={1} defaultValue={v.casePack} className="input tnum" /></div>
              <div><label className="label">Min cases</label><input name="minCases" type="number" min={1} defaultValue={v.b2bMinCases} className="input tnum" /></div>
              {(Object.keys(TIERS) as (keyof typeof TIERS)[]).map((t) => {
                const explicit = v.tierPrices.find((x) => x.tier === t);
                const fallback = tierUnitPrice({ pricePaise: v.pricePaise, tierPrices: [] }, t, settings);
                return (
                  <div key={t}><label className="label" title={TIERS[t].label}>{TIERS[t].label.split(" ")[0]}</label>
                    <input name={`tier_${t}`} type="number" step="0.01" min={0} defaultValue={explicit ? (explicit.pricePaise / 100).toFixed(2) : ""} placeholder={(fallback / 100).toFixed(2)} className="input tnum" /></div>
                );
              })}
              <button className="btn-ghost">Save</button>
            </form>
          ))}
        </section>
      )}
    </div>
  );
}
