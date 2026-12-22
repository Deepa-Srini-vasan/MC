import Link from "next/link";
import { pageGuard } from "../guard";
import { googleFeed } from "@/lib/catalog/productFeedData";
import { getSettings } from "@/lib/core/settings";
import { siteUrl } from "@/lib/core/site";
import { rupees } from "@/lib/core/money";

export const metadata = { title: "Shopping feed" };
export const dynamic = "force-dynamic";

const REASON: Record<string, string> = {
  no_photo: "No product photo. Google needs a real photo.",
  no_packs: "No active pack sizes.",
  no_price: "No price on any pack.",
};

/** The Google Merchant Center / Meta catalogue feed: its link, what's in it, and what's left out. */
export default async function FeedsPage() {
  await pageGuard("products");
  const [settings, { items, skipped }] = await Promise.all([getSettings(), googleFeed()]);
  const url = `${siteUrl()}/feeds/google.xml`;
  const on = settings.googleFeedOn > 0;
  const outOfStock = items.filter((i) => !i.inStock).length;
  const onSale = items.filter((i) => i.salePricePaise !== null).length;
  const local = /localhost|127\.0\.0\.1/.test(url);

  return (
    <div className="grid max-w-4xl gap-5">
      <div>
        <h1 className="page-title">Shopping feed</h1>
        <p className="text-sm text-ink-soft">
          Your products as a file Google Merchant Center (Shopping ads and free listings) and Meta (Facebook and Instagram shops) can read.
          It updates by itself: prices, sale prices and stock come from the store each time Google fetches it.
        </p>
      </div>

      <section className="card grid gap-3 p-5" aria-labelledby="feed-link">
        <h2 id="feed-link" className="font-bold">Feed link</h2>
        {on ? (
          <>
            <p className="break-all font-mono text-sm"><a href="/feeds/google.xml" target="_blank" className="text-leaf-700 underline">{url}</a></p>
            {local && <p className="rounded-lg bg-grain-50 px-3 py-2 text-sm text-grain-700">This is your development address. Google can only read the feed once the store is live on its real domain (SITE_URL).</p>}
          </>
        ) : (
          <p className="text-sm">The feed is <b>off</b>, so the link shows “Not found”. Turn on “Shopping feed” in <Link href="/admin/settings#googleFeedOn" className="text-leaf-700 underline">Settings</Link>.</p>
        )}
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div className="rounded-lg border border-line p-3"><dt className="text-xs text-ink-soft">Items (pack sizes)</dt><dd className="tnum text-xl font-bold">{items.length}</dd></div>
          <div className="rounded-lg border border-line p-3"><dt className="text-xs text-ink-soft">Out of stock</dt><dd className="tnum text-xl font-bold">{outOfStock}</dd></div>
          <div className="rounded-lg border border-line p-3"><dt className="text-xs text-ink-soft">With a sale price</dt><dd className="tnum text-xl font-bold">{onSale}</dd></div>
          <div className="rounded-lg border border-line p-3"><dt className="text-xs text-ink-soft">Products left out</dt><dd className={`tnum text-xl font-bold ${skipped.length ? "text-red-700" : ""}`}>{skipped.length}</dd></div>
        </dl>
      </section>

      {skipped.length > 0 && (
        <section className="card overflow-x-auto" aria-labelledby="feed-skipped">
          <h2 id="feed-skipped" className="px-5 pt-5 font-bold">Left out of the feed</h2>
          <p className="px-5 text-sm text-ink-soft">Google rejects these, so they aren&apos;t sent. Fix them and they join the feed on its next fetch.</p>
          <table className="mt-3 w-full text-sm">
            <tbody className="divide-y divide-line">
              {skipped.map((s) => (
                <tr key={s.productId}>
                  <td className="py-2 pl-5"><Link href={`/admin/products/${s.productId}`} className="font-semibold text-leaf-700 underline">{s.name}</Link></td>
                  <td className="py-2 pr-5 text-ink-soft">{REASON[s.reason]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {items.length > 0 && (
        <section className="card overflow-x-auto" aria-labelledby="feed-items">
          <h2 id="feed-items" className="px-5 pt-5 font-bold">In the feed</h2>
          <table className="mt-3 w-full min-w-[560px] text-sm">
            <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
              <tr><th className="py-2 pl-5">Item</th><th>ID (SKU)</th><th className="text-right">Price</th><th className="pr-5 text-right">Stock</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {items.slice(0, 200).map((i) => (
                <tr key={i.id}>
                  <td className="py-2 pl-5">{i.title}</td>
                  <td className="font-mono text-xs">{i.id}</td>
                  <td className="tnum text-right">{i.salePricePaise !== null ? <><s className="text-ink-faint">{rupees(i.pricePaise)}</s> {rupees(i.salePricePaise)}</> : rupees(i.pricePaise)}</td>
                  <td className="pr-5 text-right">{i.inStock ? "In stock" : <span className="text-red-700">Out of stock</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="card grid gap-2 p-5 text-sm" aria-labelledby="feed-market">
        <h2 id="feed-market" className="font-bold">Amazon and Flipkart stock &amp; prices</h2>
        <p>Download today&apos;s stock and prices for each pack (SKU), less a buffer of {settings.marketplaceStockBuffer} units{settings.marketplaceMarkupPct > 0 ? `, with ${settings.marketplaceMarkupPct}% added to prices (never above MRP)` : ""}. Change these in Settings.</p>
        <div className="flex flex-wrap gap-2">
          <a href="/admin/feeds/marketplace?channel=amazon" className="btn-ghost">Amazon file (.txt)</a>
          <a href="/admin/feeds/marketplace?channel=flipkart" className="btn-ghost">Flipkart file (.csv)</a>
        </div>
        <ul className="list-disc space-y-1 pl-5 text-xs text-ink-soft">
          <li><b>Amazon:</b> Seller Central → Catalogue → Add products via upload → Inventory files → upload the .txt as a “Price and quantity” file. SKUs must match your Amazon listings.</li>
          <li><b>Flipkart:</b> Seller Hub → Listings → Bulk update → download the template, copy the Stock and Your Selling Price columns in by Seller SKU Id, and upload.</li>
          <li>Upload at least once a day. Orders from the marketplaces are not pulled into this store yet: that needs the Amazon SP-API and Flipkart API apps on your seller accounts.</li>
        </ul>
      </section>

      <section className="card grid gap-2 p-5 text-sm" aria-labelledby="feed-how">
        <h2 id="feed-how" className="font-bold">Connect it</h2>
        <ol className="list-decimal space-y-1 pl-5">
          <li><b>Google:</b> in Merchant Center, Products → Add products → Add from a file → enter the feed link, country India, language English, and fetch daily.</li>
          <li>Set delivery costs and returns in Merchant Center (Shipping and returns); the feed sends each pack&apos;s weight but not fees, because fees depend on the address.</li>
          <li><b>Meta:</b> in Commerce Manager, Catalogue → Data sources → Data feed → Scheduled feed → the same link.</li>
        </ol>
        <p className="text-xs text-ink-soft">Each pack size is its own item (ID = SKU), grouped by product. Products have no barcode (GTIN) in the store, so the feed says so; add GS1 barcodes later for better reach. Only products on sale now are included.</p>
      </section>
    </div>
  );
}
