/**
 * Campaign attribution rules (src/lib/marketing/utm.ts): cleaning, landing rules, consent, cookie round trip, link tagging.
 * Run: npx tsx --test src/lib/marketing/utm.test.ts   (no database needed)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  attributionFromVisit, classifyReferrer, cleanCode, decodeAttribution, describeUtm, encodeAttribution,
  orderUtmFields, refHost, tagLink, withoutConsent, UTM_MAX_AGE,
} from "@/lib/marketing/utm";

const OWN = ["millets.club", "localhost"];
const NOW = Date.UTC(2026, 11, 3, 10, 0, 0);
const visit = (qs: string, ref: string | null = null, consent = true) => attributionFromVisit(new URLSearchParams(qs), ref, OWN, { consent, now: NOW });

test("cleanCode: lowercase, a-z 0-9 _ -, max 60, null when empty", () => {
  assert.equal(cleanCode("Instagram"), "instagram");
  assert.equal(cleanCode("  Diwali Sale!! 2026 "), "diwali-sale-2026");
  assert.equal(cleanCode("paid_social"), "paid_social");
  assert.equal(cleanCode("a.b/c+d"), "a-b-c-d");
  assert.equal(cleanCode("Pongal–Offer"), "pongaloffer"); // en dash dropped
  assert.equal(cleanCode("<script>alert(1)</script>"), "scriptalert1-script");
  assert.equal(cleanCode("தமிழ்"), null);
  assert.equal(cleanCode("---"), null);
  assert.equal(cleanCode(""), null);
  assert.equal(cleanCode(null), null);
  const long = cleanCode("x".repeat(100));
  assert.equal(long?.length, 60);
  assert.ok(!cleanCode(`${"a".repeat(59)}-b`)!.endsWith("-"));
});

test("refHost keeps the host only", () => {
  assert.equal(refHost("https://www.Instagram.com/p/abc?igsh=secret"), "instagram.com");
  assert.equal(refHost("https://l.facebook.com/l.php?u=x"), "l.facebook.com");
  assert.equal(refHost("android-app://com.google.android.gm/"), null);
  assert.equal(refHost("not a url"), null);
  assert.equal(refHost(null), null);
});

test("classifyReferrer: search → organic, social sites, others → referral", () => {
  assert.deepEqual(classifyReferrer("google.co.in"), { source: "google", medium: "organic" });
  assert.deepEqual(classifyReferrer("bing.com"), { source: "bing", medium: "organic" });
  assert.deepEqual(classifyReferrer("l.instagram.com"), { source: "instagram", medium: "social" });
  assert.deepEqual(classifyReferrer("m.facebook.com"), { source: "facebook", medium: "social" });
  assert.deepEqual(classifyReferrer("t.co"), { source: "twitter", medium: "social" });
  assert.deepEqual(classifyReferrer("blog.foodie.co.in"), { source: "foodie", medium: "referral" });
});

test("utm tags win and are cleaned", () => {
  const a = visit("utm_source=Instagram&utm_medium=Social&utm_campaign=Diwali%20Sale", "https://l.instagram.com/");
  assert.deepEqual(
    { s: a?.source, m: a?.medium, c: a?.campaign, r: a?.ref, x: a?.tagged },
    { s: "instagram", m: "social", c: "diwali-sale", r: "l.instagram.com", x: true },
  );
});

test("direct visits, our own pages and payment gateways are not a source", () => {
  assert.equal(visit(""), null);
  assert.equal(visit("", "https://millets.club/c/ragi"), null);
  assert.equal(visit("", "https://www.millets.club/"), null);
  assert.equal(visit("", "https://api.razorpay.com/v1/checkout"), null);
  assert.equal(visit("q=ragi&page=2"), null);
});

test("click ids and referrers (with consent)", () => {
  const g = visit("gclid=abc123");
  assert.equal(g?.source, "google"); assert.equal(g?.medium, "cpc"); assert.equal(g?.gclid, true); assert.equal(g?.tagged, false);
  const f = visit("fbclid=xyz", "https://l.instagram.com/");
  assert.equal(f?.source, "instagram"); assert.equal(f?.medium, "social"); assert.equal(f?.fbclid, true);
  const r = visit("", "https://www.google.com/");
  assert.equal(r?.source, "google"); assert.equal(r?.medium, "organic"); assert.equal(r?.ref, "google.com");
  // utm + gclid: utm tags kept, click flag recorded, never the id itself
  const both = visit("utm_source=google&utm_medium=cpc&gclid=SECRET");
  assert.equal(both?.gclid, true);
  assert.ok(!encodeAttribution(both!).includes("SECRET"));
});

test("declined analytics: only the link's utm tags", () => {
  assert.equal(visit("gclid=abc", null, false), null);
  assert.equal(visit("", "https://www.google.com/", false), null);
  const a = visit("utm_source=whatsapp&utm_medium=broadcast&fbclid=1", "https://l.facebook.com/", false);
  assert.deepEqual({ s: a?.source, r: a?.ref, f: a?.fbclid, g: a?.gclid }, { s: "whatsapp", r: null, f: false, g: false });
});

test("cookie round trip, tampering and 30-day expiry", () => {
  const a = visit("utm_source=Instagram&utm_medium=social&utm_campaign=Diwali&gclid=1", "https://instagram.com/")!;
  const raw = encodeAttribution(a);
  assert.deepEqual(decodeAttribution(raw, NOW), a);
  assert.equal(decodeAttribution(raw, NOW + (UTM_MAX_AGE + 60) * 1000), null);
  assert.equal(decodeAttribution("s=x", NOW), null); // no time
  assert.equal(decodeAttribution("garbage%%%", NOW), null);
  assert.equal(decodeAttribution(`s=${"a".repeat(500)}&t=${NOW / 1000}`, NOW), null);
  const edited = decodeAttribution(`s=Evil%20<b>&m=x&r=evil.com/path?a=1&t=${NOW / 1000}`, NOW);
  assert.equal(edited?.source, "evil-b");
  assert.equal(edited?.ref, null); // a ref with a path is not a host
});

test("order fields: extras only with consent; describeUtm", () => {
  const a = visit("utm_source=instagram&utm_medium=social&utm_campaign=diwali-sale&fbclid=1", "https://instagram.com/")!;
  assert.deepEqual(orderUtmFields(a, true), { utmSource: "instagram", utmMedium: "social", utmCampaign: "diwali-sale", landingRef: "instagram.com", hasGclid: false, hasFbclid: true });
  assert.deepEqual(orderUtmFields(a, false), { utmSource: "instagram", utmMedium: "social", utmCampaign: "diwali-sale", landingRef: null, hasGclid: false, hasFbclid: false });
  const fromReferrer = visit("", "https://www.google.com/")!;
  assert.equal(withoutConsent(fromReferrer), null);
  assert.equal(orderUtmFields(fromReferrer, false).utmSource, null);
  assert.equal(orderUtmFields(null, true).utmSource, null);
  assert.equal(describeUtm({ utmSource: "instagram", utmMedium: "social", utmCampaign: "diwali-sale" }), "instagram / social / diwali-sale");
  assert.equal(describeUtm({ utmSource: "google", utmMedium: null, utmCampaign: null }), "google / – / –");
  assert.equal(describeUtm({ utmSource: null, utmMedium: null, utmCampaign: null }), null);
});

test("tagLink: own links only, keeps query and #fragment, never overrides existing tags", () => {
  const site = "https://millets.club";
  const t = { source: "whatsapp", medium: "followup", campaign: "review" };
  assert.equal(tagLink(`${site}/p/ragi-flour#reviews`, t, site), `${site}/p/ragi-flour?utm_source=whatsapp&utm_medium=followup&utm_campaign=review#reviews`);
  assert.equal(tagLink("/c/ragi?sort=new", t, site), "/c/ragi?sort=new&utm_source=whatsapp&utm_medium=followup&utm_campaign=review");
  assert.equal(tagLink("https://youtube.com/watch?v=1", t, site), "https://youtube.com/watch?v=1");
  assert.equal(tagLink("https://millets.club.evil.com/x", t, site), "https://millets.club.evil.com/x");
  assert.equal(tagLink("//evil.com/x", t, site), "//evil.com/x");
  assert.equal(tagLink(`${site}/?utm_source=insta`, t, site), `${site}/?utm_source=insta`);
  assert.equal(tagLink(`${site}/x`, { source: "whatsapp", medium: "broadcast", campaign: "Diwali Offer 2026" }, site), `${site}/x?utm_source=whatsapp&utm_medium=broadcast&utm_campaign=diwali-offer-2026`);
  assert.equal(tagLink("", t, site), "");
});
