# src/lib — the store's logic, by topic

Import with the `@/lib/<topic>/<file>` alias. Tests (`*.test.ts`) sit next to the file they test.
Files named `...Rules.ts` hold pure rules (no database), so they are easy to test.

| Folder | What is in it |
|---|---|
| `core/` | Database client, settings, site info, money and dates (IST), CSV / XLSX / PDF helpers, rate limits, audit log, privacy, software updates, file storage (`storage/`: disk or S3). |
| `auth/` | Customer and staff sign-in: passwords, OTP, one-tap, two-factor (TOTP), staff security, API keys, profile. |
| `catalog/` | Products and categories, attributes, nutrition, pricing, bundles, recommendations, shelf life, product feeds, barcodes. |
| `orders/` | Orders, splits, tags, alerts, self-service, pick lists, packaging, returns and refunds, cash on delivery checks, cart recovery, subscriptions. |
| `payments/` | Razorpay and Cashfree, gateway refunds, payment recovery, EMI, wallet, gift cards, reconciliation. |
| `finance/` | GST and tax, GSTIN, invoices, quotes, credit notes, books (accounting), reports and exports. |
| `b2b/` | Business customers: price slabs, advances, dues and statements. |
| `shipping/` | Shipping rules, couriers (`courier/`), delivery estimates, pincodes, local delivery slots and riders. |
| `inventory/` | Warehouses, stock alerts, purchasing, production planning. |
| `marketing/` | Offers, campaigns, segments, loyalty and tiers, affiliates, newsletter, analytics, UTM tags, landing pages, welcome popup. |
| `messaging/` | Email, WhatsApp, SMS templates, push notifications, chat, support tickets, webhooks. |
| `content/` | Articles, FAQ, home sections, media library, uploads, redirects, store content, site art, story book and game helpers. |
