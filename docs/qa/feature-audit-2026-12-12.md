# Feature audit: what's built and what's missing

**Date:** 12 December 2026
**Compared against:** the original plan in `../ecommerce-flow.html` ("Nutri Foodzee Store Blueprint", 30 Nov 2026) and the README's "Before going live" list.
**Method:** I read the code for every item in the blueprint; README claims don't count without code behind them. I also ran the app locally, ran all automated checks, and opened the main pages.

Legend: ✅ done · 🟡 partly done · ❌ missing

---

## 1. Health check

| Check | Result |
|---|---|
| App starts (`npm run dev`) | ✅ after reinstalling dependencies (see Setup issue below) |
| Type check (`tsc --noEmit`) | ✅ no errors |
| Lint (`next lint`) | ✅ no errors, 4 minor warnings (unused `eslint-disable` comments; one unused expression in `src/lib/marketing/affiliates.ts:66`) |
| Unit tests (all 34 test files) | ✅ 187 passed, 0 failed |
| Storefront pages (home, category, product, search, boxes, recipes, FAQ, business, track, login, checkout, gift cards, compare, policies, privacy request, Tamil, Hindi) | ✅ all load (200) |
| sitemap.xml, robots.txt, Google product feed, health API, web app manifest | ✅ all load |
| Admin login (seeded dev account) and dashboard | ✅ works, shows test orders |
| Admin pages (all 65 sections, signed in) | ✅ all load (200), no error pages |

> **Note (fixed 14 Dec):** `npm test` now runs every test file; `npm run test:sigv4` still runs just the storage signer test.

**Setup issue fixed today:** the project folder was received over AirDrop, so macOS quarantined every file in `node_modules` and refused to load Prisma's database engine, and every page returned an error. A fresh `npm ci` + `npx prisma generate` fixed it. If the folder is copied over AirDrop again, the same will happen.

---

## 2. Must fix before launch

These are placeholders or gaps that would be a legal, money or trust problem on day one.

| # | What | Where | Status |
|---|---|---|---|
| 1 | Tax invoice shows seller **GSTIN and FSSAI as "[to be added]"**, hardcoded; it ignores the `STORE_GSTIN` setting that purchase orders and credit notes already use | `src/app/invoice/[number]/page.tsx:50` | ❌ |
| 2 | **FSSAI licence number** in the footer is a placeholder; FSSAI number is not shown on product pages | `src/components/SiteFooter.tsx:48` | ❌ |
| 3 | **B2B bank details** for transfers are "[to be added]" | `src/app/(store)/b2b/orders/[number]/page.tsx:13` | ❌ |
| 4 | Grievance officer is still "[to be added]" (set in Admin → Store info) | admin setting | ❌ |
| 5 | **Product nutrition values** in the seed data are placeholders ("— g"); real label values needed | `prisma/seed.ts:15` | ❌ |
| 6 | Policies text is a draft; privacy rules need a lawyer's review under the DPDP Act (several `TODO(lawyer)` notes) | `src/app/(store)/policies/[slug]/page.tsx`, `src/lib/content/storeContent.ts`, `src/lib/core/settings.ts` | 🟡 |
| 7 | **No 301 redirects** from the old site's URLs; this loses Google rankings at switch-over | `next.config.ts`, `src/middleware.ts` | ❌ |
| 8 | **Migration import** handles products, prices and stock only; no import for customers, past orders or reviews | `src/lib/core/csvImport.ts` | 🟡 |
| 9 | Provider code written from docs but **not yet checked against the live APIs**: Shiprocket (about 12 `TODO(verify)`), Razorpay refund/settlement payloads, Razorpay sync | `src/lib/shipping/courier/shiprocket.ts`, `src/app/api/payments/razorpay/webhook/route.ts`, `src/lib/payments/razorpaySync.ts` | 🟡 |
| 10 | WhatsApp templates must be approved in Meta, per language | `src/lib/messaging/messageTemplates.ts` | 🟡 |
| 11 | Tamil and Hindi text are machine drafts; needs a native speaker's review | `src/i18n/ta`, `src/i18n/hi` | 🟡 |
| 12 | Live keys, Postgres, S3, cron jobs, real admin account (see README → Before going live, DEPLOY.md) | env / hosting | ❌ not set up |

---

## 3. Retail store (D2C): missing or partial

| Area | Item | Status | Details |
|---|---|---|---|
| Checkout | **Guest checkout** | ❌ | Blueprint says "guest checkout allowed"; the app requires login to order (`src/app/api/orders/route.ts:67`) |
| COD | **"Reply YES" WhatsApp confirmation** | 🟡 | Message is sent, but there's no inbound WhatsApp webhook, so staff confirm by hand |
| COD | **Auto-cancel when the customer doesn't confirm** | ❌ | No job cancels unconfirmed COD orders |
| COD | **OTP for high-value COD orders** | ❌ | High-value orders only get a tag |
| Refunds | **Refund to source through the gateway** | 🟡 | Refunds are recorded after staff pay them by hand; no Razorpay/Cashfree refund API call (`src/lib/orders/refunds.ts`) |
| Subscriptions | **UPI AutoPay / e-mandate** | ❌ | `chargeMandate()` only works in test mode; live renewals always fall back to a WhatsApp payment link (`src/lib/orders/subscriptions.ts:65`) |
| Confirmation | **Order SMS** | ❌ | SMS is used only for login codes; order updates go by WhatsApp, email and push |
| Confirmation | **GST invoice as PDF** | 🟡 | Invoice is a printable web page; no PDF is generated or emailed |
| Confirmation | Delivery estimate on the thank-you page | ❌ | |
| Analytics | **Meta Conversions API** (server-side) | ❌ | Only the browser pixel, which is lost when visitors decline cookies |
| Search | **Autocomplete** | ❌ | Synonyms (ragi, kambu…) and "did you mean" work; the search box has no suggestions |
| Browse | "Discount" sort | ❌ | Popular, newest and price sorts exist |
| Browse | Diet and age-group filters | 🟡 | Only through tags/attributes staff set up; no dedicated fields |
| Cart | Full cart page | ❌ | Slide-out cart only |
| Cart | Change pack size in cart | ❌ | Quantity can be changed |
| Cart | Coupon field in cart | 🟡 | Coupon is at checkout only |
| Offers | Fixed-price "3 @ ₹299" offer type | 🟡 | Only through Build-a-box; offers engine has % off, flat off, buy X get Y, free gift |
| Cart | Add-ons "under ₹200" | 🟡 | Upsell exists, no price cap |
| Shipping | **Express shipping option** | ❌ | Only standard + local delivery slots |
| Home | "Shop by need" (kids, diabetic, weight, protein) | ❌ | |
| Home | Instagram reels | ❌ | Recipe videos and testimonials exist |
| Home | Newsletter / explicit WhatsApp opt-in | 🟡 | Marketing is opt-out; no email newsletter sign-up |
| Support | Ticket system | 🟡 | Live chat with open/closed threads stands in for tickets |
| Support | Inbound WhatsApp support | ❌ | Footer link only |
| Post-purchase | Reorder from WhatsApp | 🟡 | One-tap reorder works in the account; WhatsApp sends a reminder link only |
| Statuses | "Replaced" order state | 🟡 | Kept on the return request; the order returns to Delivered |

**Retail done (checked in code):** home sections, trust badges, free-shipping bar, category pages, millet synonyms in search, quick view, wishlist, price per kg, product page (variants, MRP, nutrition, allergens, veg mark, delivery date by pincode, reviews with photos, Q&A, frequently bought together, subscribe & save), Build-a-box combos, saved carts across devices, abandoned-cart WhatsApp, mobile OTP login, saved addresses, pincode check, GSTIN at checkout, COD fee/limit, prepaid discount, Razorpay + Cashfree with webhook confirmation, failed-payment retry link, GA4 + Meta pixel, tracking page, RTO/NDR handling, review requests, reorder reminders, subscriptions (skip/pause/cancel), loyalty points, referrals, returns with photo proof, store credit, live chat, FAQ, recipes/blog, sitemap with hreflang, schema markup, landing pages, Tamil/Hindi (draft), gift cards.

---

## 4. B2B portal: missing or partial

| Item | Status | Details |
|---|---|---|
| **Payment reminders for overdue dues** | ❌ | No reminder job for overdue credit |
| **Statement document / download** | 🟡 | Outstanding and overdue totals are shown on screen only |
| **Proforma invoice** | ❌ | |
| Quote as PDF | 🟡 | Quote is an online page + WhatsApp link |
| **E-invoice (IRN) and e-way bill API** | 🟡 | Staff type the numbers in by hand; shipping above ₹50,000 is blocked until entered |
| **Live GSTIN lookup** | 🟡 | Format and check-digit only; legal name must be checked on the GST portal by hand |
| Partial advance payment | ❌ | |
| Slab discounts by quantity | ❌ | Tier prices only |
| Upload order from Excel/CSV file | 🟡 | Paste "SKU, cases" works; no file upload |
| Spec sheets and lab report downloads | ❌ | |
| Reorder last B2B order | ❌ | |
| Assigned sales contact on WhatsApp | ❌ | |
| Saved B2B shipping addresses | 🟡 | Registered address, or one other address per order |
| Lead form by district | 🟡 | State only |
| Partial shipment for B2B orders | 🟡 | Order split exists but is blocked for B2B |

**B2B done:** registration with GSTIN check, approval/rejection, 4 price tiers, case packs, minimum cases and order value, quick order by SKU, quotes, credit limit and days with block on overdue, pay by credit/bank transfer/online, team members (Buyer / Accounts), order history, e-way bill rule, lead capture routed to sales.

---

## 5. Admin panel and staff roles: missing or partial

| Item | Status | Details |
|---|---|---|
| **"Accounts" staff role** (invoices, GST reports, credit notes, no product changes) | ❌ | Roles are Admin, Manager, Sales, Warehouse, Support, Delivery (`src/lib/auth/auth.ts:13`) |
| Per-role refund limit for Support | ❌ | Only an overall refund policy cap |
| Bulk invoice printing and pick list | 🟡 | Bulk packing slips and labels work; invoices print one at a time |
| Near-expiry clearance list | 🟡 | Near-expiry is flagged; no clearance/markdown workflow |
| Expiry report | 🟡 | Only inside the stock valuation report |
| Menu editor, certificates page | ❌ | Policies are hardcoded |
| "Repeat buyers" customer segment | 🟡 | Lapsed, tiers, subscribers exist |

**Admin done:** dashboard, products and pack sizes, SEO fields, bulk CSV import, batches with FEFO, stock inward/adjustment/damage write-off, batch recall lookup, orders with status workflow and courier booking, B2B admin, customers, coupons, offers, bundles, subscriptions, loyalty, reviews, WhatsApp/SMS campaigns, home page editor, recipes/articles, FAQs, landing pages, reports with GSTR-1 files, staff and roles, audit log (about 300 logged actions), 2FA for admins, data export/delete requests, purchase orders, suppliers, warehouses, production, returns, gift cards, live chat inbox, Tally/Zoho export.

---

## 6. Integrations and infrastructure

| Item | Status | Details |
|---|---|---|
| Razorpay, Cashfree | ✅ code done | Need live keys |
| Shiprocket | ✅ code done | Needs keys and checking against live API (see §2 #9) |
| WhatsApp Cloud API, MSG91 SMS, email (Resend) | ✅ code done | Need keys and approved templates |
| UPI AutoPay | ❌ | See §3 |
| GST / e-invoice / e-way bill API | ❌ | |
| Zoho Books / Tally | 🟡 | File export only, no live sync |
| Search engine (Meilisearch/Algolia) | 🟡 | Database search with synonyms; fine at current catalogue size |
| Marketplaces (Amazon, Flipkart) | ❌ | Phase 3 in the blueprint; a general `/api/v1` exists |
| Redis | ❌ | Rate limiting is in memory, so it won't work across several servers |
| Job queue / workers | 🟡 | Scheduled HTTP cron routes instead of a queue |
| Error tracking (Sentry) | 🟡 | Errors go to a Slack/Discord webhook instead |
| S3 storage | ✅ | Switch on with `STORAGE=s3` |
| Postgres | ✅ ready | Dev uses SQLite; Postgres schema and migration scripts exist |

---

## 7. Phase 3 (not started; expected per the roadmap)

Android/iOS app, marketplace stock sync, distributor field app, personalised recommendations (a basic `/api/recommendations` exists).

---

## Suggested order of work

1. Fill in the placeholders in §2 (GSTIN/FSSAI on invoice and footer, bank details, grievance officer, nutrition data), and make the invoice read `STORE_GSTIN`.
2. 301 redirects and customer/order/review import, before switching the domain.
3. COD controls: auto-cancel unconfirmed COD orders, inbound WhatsApp "YES", OTP for high-value COD.
4. Gateway refunds via API, and the invoice as a PDF.
5. Decide on guest checkout (blueprint says yes; the app currently requires login).
6. "Accounts" staff role, B2B overdue reminders, statement download.
7. Everything else in §3–§6 as time allows.

---

## Update 13 Dec 2026: P1 fixes

Built and tested in the running app (typecheck clean, 203/203 unit tests pass):

| Item | What changed | Tested |
|---|---|---|
| Seller GSTIN, FSSAI, bank details | New **Admin → Store info & banner → Legal** form (checked formats). Used by invoice, credit notes, purchase orders, accounting, B2B bank-transfer page, footer and every product page ("Marketed by … FSSAI Lic. No. … Country of origin: India"). Shows "[to be added]" until filled. | Validation errors; invoice and product page render |
| COD confirm by WhatsApp reply | `/api/whatsapp/webhook`: YES / ஆம் / हाँ / 👍 confirms, NO cancels the customer's pending COD order (last 7 days). Signed by `WHATSAPP_APP_SECRET`. | NFZ-100008 confirmed by a Tamil "yes"; repeat ignored |
| COD reminder + auto-cancel | Payments cron: one reminder at 24 h, cancel at 48 h (Settings → COD). Stock goes back on sale. | Reminded once, then cancelled |
| Refund to card / UPI | Refund method "Back to card / UPI via gateway (automatic)" calls Razorpay or Cashfree; refund id saved; lock stops double refunds; GST credit note as before. | ₹50 on NFZ-100018 through the test gateway, credit note issued |
| 301 redirects | `/products/…`, `/collections/…`, `/blogs/…` go to the same-named product / category / recipe. **Admin → Redirects** for renamed items and `/pages/…` (paste or CSV; links to other sites refused; chains flattened). | All URL shapes; admin form |
| Customer import | **Admin → Import from CSV → Customers** (reads Shopify export headings). Offers stay off unless the file says the customer agreed. Staff numbers untouched. | Preview + apply on 7 sample rows, rolled back |

Still open in code:
- **Import of past orders and reviews**: not built (customers only).
- ~~Thank-you page says "WhatsApp and SMS"~~ fixed 13 Dec: now says WhatsApp and names the number.
- Customer WhatsApp messages other than a YES/NO reply are ignored (no support inbox).

Database: new `Redirect` table. `prisma/migrations/0001_init` was rebuilt (`npm run db:pg:baseline`, allowed before the first production migrate).

### Guest checkout (13 Dec, decided: prepaid only)

"Continue as guest" under the OTP login at checkout. Guests pay online only; cash on delivery, wallet, points, referral codes and first-order offers need a login, and guests always get member prices (so typing someone else's number gains nothing). The order is linked to the mobile number entered, so it appears in that account after an OTP login; a new account made this way gets no offers until the person agrees. Staff, business and on-hold numbers must log in. The browser that placed the order can pay for it and see it on the Track page (cookie `nfz_guest_orders`, listed on the cookie policy). Nothing is messaged to the number before payment. Tested with NFZ-100019.
