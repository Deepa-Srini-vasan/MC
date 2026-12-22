/**
 * Stock and price files for Amazon and Flipkart (QA-103): staff download them from Admin → Shopping feed and
 * upload them in Seller Central / Seller Hub, so marketplace listings show what the store really has.
 * A live two-way sync (orders back into the store) needs the Amazon SP-API and Flipkart Marketplace API
 * apps, which need the seller accounts; these files are the step before that.
 *
 * Pure: takes the feed products, so it can be tested.
 */
import type { FeedProduct } from "@/lib/catalog/productFeed";
import { toCsv } from "@/lib/core/csv";

export type MarketplaceOpts = { bufferUnits: number; markupPct: number; handlingDays: number };

export type MarketRow = { sku: string; name: string; mrp: number; price: number; qty: number };

/** One row per pack: stock less the buffer (never below 0), price with the marketplace mark-up, never above MRP. */
export function marketplaceRows(products: FeedProduct[], o: MarketplaceOpts): MarketRow[] {
  return products.flatMap((p) =>
    p.variants.map((v) => {
      const marked = Math.round((v.pricePaise * (100 + Math.max(0, o.markupPct))) / 100);
      const price = Math.min(v.mrpPaise, marked);
      return { sku: v.sku, name: `${p.name} ${v.label}`, mrp: v.mrpPaise / 100, price: price / 100, qty: Math.max(0, v.stock - Math.max(0, o.bufferUnits)) };
    }),
  );
}

/** Amazon "Price and Quantity" inventory file (tab-delimited text), for Seller Central → Add products via upload. */
export function amazonPriceQuantity(rows: MarketRow[], o: MarketplaceOpts) {
  const head = ["sku", "price", "minimum-seller-allowed-price", "maximum-seller-allowed-price", "quantity", "handling-time", "fulfillment-channel"];
  const clean = (s: string) => s.replace(/[\t\r\n]/g, " ");
  return [head.join("\t"), ...rows.map((r) => [clean(r.sku), r.price.toFixed(2), "", "", String(r.qty), String(o.handlingDays), ""].join("\t"))].join("\n") + "\n";
}

/** Flipkart stock and price columns, to paste into the listing-update template from Seller Hub. */
export function flipkartStockPrice(rows: MarketRow[]) {
  return toCsv(["Seller SKU Id", "Product", "MRP", "Your Selling Price", "Stock"], rows.map((r) => [r.sku, r.name, r.mrp.toFixed(2), r.price.toFixed(2), r.qty]));
}
