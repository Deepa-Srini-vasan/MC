/**
 * Google Merchant Center feed (src/lib/catalog/productFeed.ts). Run: npx tsx --test src/lib/catalog/productFeed.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { feedItems, googleFeedXml, plainText, xmlEscape, type FeedProduct } from "@/lib/catalog/productFeed";

const base = "https://shop.example";
const p = (o: Partial<FeedProduct> = {}): FeedProduct => ({
  id: "p1", slug: "ragi-noodles", name: "Ragi Noodles", shortDesc: "Ragi noodles", description: "**No maida.** Ready in 5 minutes.",
  category: "Noodles & Pasta", imageUrl: "/uploads/ragi.jpg", milletType: "ragi", isBestSeller: true, isCombo: false,
  variants: [
    { id: "v1", sku: "RN-200", label: "Pack of 1 – 200 g", mrpPaise: 9900, pricePaise: 8900, weightGrams: 240, stock: 5 },
    { id: "v2", sku: "RN-200x4", label: "Pack of 4", mrpPaise: 39600, pricePaise: 39600, weightGrams: 950, stock: 0 },
  ],
  ...o,
});

test("one item per pack, grouped, with sale price and stock", () => {
  const { items, skipped } = feedItems([p()], base);
  assert.equal(skipped.length, 0);
  assert.equal(items.length, 2);
  assert.deepEqual(items.map((i) => [i.id, i.groupId, i.inStock, i.salePricePaise]), [["RN-200", "p1", true, 8900], ["RN-200x4", "p1", false, null]]);
  assert.equal(items[0].title, "Ragi Noodles – Pack of 1 – 200 g");
  assert.equal(items[0].imageLink, "https://shop.example/uploads/ragi.jpg");
  assert.equal(items[0].link, "https://shop.example/p/ragi-noodles?v=v1");
  assert.equal(items[0].description, "Ragi noodles. No maida. Ready in 5 minutes.");
});

test("a single pack has no group and keeps the plain name", () => {
  const { items } = feedItems([p({ variants: [p().variants[0]] })], base);
  assert.equal(items[0].groupId, null);
  assert.equal(items[0].title, "Ragi Noodles");
});

test("products Google would reject are listed, not sent", () => {
  const { items, skipped } = feedItems([p({ imageUrl: null }), p({ id: "p2", variants: [] }), p({ id: "p3", variants: [{ ...p().variants[0], pricePaise: 0 }] })], base);
  assert.equal(items.length, 0);
  assert.deepEqual(skipped.map((s) => s.reason), ["no_photo", "no_packs", "no_price"]);
});

test("XML is escaped and has the required fields", () => {
  const { items } = feedItems([p({ name: "Millet <Mix> & More" })], base);
  const xml = googleFeedXml(items, { siteUrl: base, brand: "Nutri Foodzee", title: "Nutri Foodzee" });
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(xml, /xmlns:g="http:\/\/base.google.com\/ns\/1.0"/);
  assert.match(xml, /<title>Millet &lt;Mix&gt; &amp; More – Pack of 1 – 200 g<\/title>/);
  assert.match(xml, /<g:price>99.00 INR<\/g:price><g:sale_price>89.00 INR<\/g:sale_price>/);
  assert.match(xml, /<g:availability>out_of_stock<\/g:availability>/);
  assert.match(xml, /<g:google_product_category>422<\/g:google_product_category>/);
  assert.match(xml, /<g:custom_label_0>ragi<\/g:custom_label_0><g:custom_label_1>bestseller<\/g:custom_label_1>/);
  assert.doesNotMatch(xml, /custom_label_2/);
  assert.equal(xmlEscape("a\u0001b'\""), "ab&apos;&quot;");
});

test("plain text strips markdown and cuts at a word", () => {
  assert.equal(plainText("## Hi [there](https://x) <b>you</b>", 100), "Hi there you");
  const long = plainText("word ".repeat(50), 30);
  assert.ok(long.length <= 30 && long.endsWith("…"));
});
