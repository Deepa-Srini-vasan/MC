/**
 * Email rendering (src/lib/messaging/emailTemplates.ts): variables, escaping, safe links, unsubscribe footer.
 * Run: npx tsx --test src/lib/messaging/emailTemplates.test.ts   (no database needed)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { EMAIL_DEFS, EMAIL_KEYS, LEGAL_FOOTER, defaultContent, isDefaultContent, renderEmail, sampleVars, unknownVars, type EmailContent } from "@/lib/messaging/emailTemplates";

const SITE = "https://millets.club";
const base: EmailContent = { subject: "Hi {{name}}", preheader: "", body: "Hello {{name}}", buttonText: "", buttonLink: "" };

test("every built-in email renders, uses only its own variables, and keeps the legal name", () => {
  for (const key of EMAIL_KEYS) {
    const c = defaultContent(key);
    assert.deepEqual(unknownVars(key, c), [], key);
    const e = renderEmail(c, { siteUrl: SITE, vars: sampleVars(SITE), unsubscribeUrl: EMAIL_DEFS[key].marketing ? `${SITE}/unsubscribe/x` : undefined });
    assert.ok(e.subject.length > 0 && !e.subject.includes("{{"), key);
    assert.ok(!e.html.includes("{{") && !e.text.includes("{{"), key);
    assert.ok(e.html.includes("MM Nutri Foodzee Pvt Ltd") && e.text.includes(LEGAL_FOOTER), key);
    assert.equal(isDefaultContent(key, c), true);
  }
});

test("variables are filled; a missing name falls back to “there”", () => {
  assert.equal(renderEmail(base, { siteUrl: SITE, vars: { name: "Priya" } }).subject, "Hi Priya");
  assert.equal(renderEmail(base, { siteUrl: SITE, vars: {} }).subject, "Hi there");
});

test("customer-controlled values are plain text: no HTML, no markdown links", () => {
  const e = renderEmail({ ...base, body: "Hello {{name}}" }, { siteUrl: SITE, vars: { name: `<img src=x onerror=alert(1)> [win](https://evil.example)` } });
  assert.ok(!e.html.includes("<img src=x"));
  assert.ok(e.html.includes("&lt;img src=x"));
  assert.ok(!e.html.includes('href="https://evil.example"'));
});

test("staff-typed HTML is escaped and unsafe links are dropped", () => {
  const e = renderEmail({ ...base, body: `<script>x</script> [bad](javascript:alert(1)) [ok](/recipes)` }, { siteUrl: SITE, vars: {} });
  assert.ok(!e.html.includes("<script>"));
  assert.ok(!e.html.includes("javascript:"));
  assert.ok(e.html.includes(`href="${SITE}/recipes"`), "relative links become absolute");
});

test("only link variables can be a link address", () => {
  const good = renderEmail({ ...base, buttonText: "Go", buttonLink: "{{link}}" }, { siteUrl: SITE, vars: { link: "/order/MC-1" } });
  assert.ok(good.html.includes(`href="${SITE}/order/MC-1"`));
  const bad = renderEmail({ ...base, body: "[x]({{name}})" }, { siteUrl: SITE, vars: { name: "https://evil.example" } });
  assert.ok(!bad.html.includes("evil.example\""));
});

test("unsubscribe link only on offer emails", () => {
  assert.ok(renderEmail(base, { siteUrl: SITE, vars: {}, unsubscribeUrl: `${SITE}/unsubscribe/t` }).html.includes(`${SITE}/unsubscribe/t`));
  assert.ok(renderEmail(base, { siteUrl: SITE, vars: {} }).html.includes("service message"));
});

test("unknown variables are reported", () => {
  assert.deepEqual(unknownVars("welcome", { ...base, body: "{{orderNumber}} {{name}} {{ coupon }}" }), ["orderNumber", "coupon"]);
});
