import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanTarget, guessFromOldPath, normalisePath, parseRedirectLine } from "@/lib/content/redirectRules";

test("normalisePath strips host, query, trailing slash and case", () => {
  assert.equal(normalisePath("https://Shop.example.com/Products/Ragi-Noodles/?variant=12#x"), "/products/ragi-noodles");
  assert.equal(normalisePath("products//ragi"), "/products/ragi");
  assert.equal(normalisePath("/"), null);
  assert.equal(normalisePath(""), null);
});

test("cleanTarget keeps only paths on this store", () => {
  assert.equal(cleanTarget("/p/ragi"), "/p/ragi");
  assert.equal(cleanTarget("https://www.nutrifoodzee.com/c/all?sort=new", "nutrifoodzee.com"), "/c/all?sort=new");
  assert.equal(cleanTarget("https://other.site/x", "nutrifoodzee.com"), null);
  assert.equal(cleanTarget("https://other.site/x"), null);
  assert.equal(cleanTarget("//evil.com/x"), null);
  assert.equal(cleanTarget("javascript:alert(1)"), null);
  assert.equal(cleanTarget("p/ragi"), null);
});

test("parseRedirectLine reads comma, tab and space separated pairs", () => {
  assert.deepEqual(parseRedirectLine("/products/a, /p/b"), { from: "/products/a", to: "/p/b" });
  assert.deepEqual(parseRedirectLine("https://old.store/pages/about\t/pages/our-story"), { from: "/pages/about", to: "/pages/our-story" });
  assert.equal(parseRedirectLine("# comment"), null);
  assert.equal(parseRedirectLine(""), null);
});

test("parseRedirectLine rejects bad lines", () => {
  for (const l of ["/products/a", "/products/a, https://other.site", "/p/a, /p/a", "/products/a, //evil.com"]) {
    assert.ok(parseRedirectLine(l) && "error" in parseRedirectLine(l)!, l);
  }
});

test("guessFromOldPath maps Shopify-style URLs by slug", () => {
  assert.deepEqual(guessFromOldPath("/products/ragi-noodles"), { kind: "product", slug: "ragi-noodles" });
  assert.deepEqual(guessFromOldPath("/collections/snacks/products/ragi-chips"), { kind: "product", slug: "ragi-chips" });
  assert.deepEqual(guessFromOldPath("/collections/snacks"), { kind: "category", slug: "snacks" });
  assert.deepEqual(guessFromOldPath("/collections/all"), { kind: "all" });
  assert.deepEqual(guessFromOldPath("/blogs/recipes/ragi-dosa"), { kind: "article", slug: "ragi-dosa" });
  assert.equal(guessFromOldPath("/pages/about"), null);
});
