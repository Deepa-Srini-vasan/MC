# Client questionnaire: what was applied (13 Dec 2026)

Source: the scanned client questionnaire PDF (12 pages, filled by hand). The client filled it on 20 Nov 2026.
Status key: **Applied** = changed in the app now · **Already built** = the store already does this · **Gap** = not built yet · **Ask** = the answer is unclear or clashes with something, so confirm with the client.

## Applied now

| # | Client answer | What changed in the app |
|---|---|---|
| 1.3 | Y387, SIDCO Industry, opp. Andipalayam | Store address: "Y-387, SIDCO Industrial Estate, Opp. Andipalayam, Tiruchengode, Namakkal, Tamil Nadu". Shown in the footer. |
| 1.4 | GSTIN 33DNQPM1622A1ZE | Legal → GSTIN. Passes the checksum; state is Tamil Nadu. |
| 1.5 | FSSAI 12423014000335 | Legal → FSSAI. Shown in the footer, on product pages and on invoices. |
| 1.7 / 1.10 / 8.1 | Customer care and WhatsApp 97905 77015; email innovativefoodstore@gmail.com | Store info: phone, WhatsApp and email. |
| 6.1 | Free shipping from ₹1,000 | Settings: free shipping above ₹1,000 (was ₹1,999). The fee below it stays ₹60, because the client gave no fee. |
| 6.6 | No guest checkout | New setting **Guest checkout** (Admin → Settings), now set to 0. The checkout hides "Continue as guest", and the orders API refuses guest orders. Set it to 1 to bring guest checkout back. |
| 6.7 | Minimum order ₹299 | New setting **Minimum order (₹)**, now ₹299. It counts item value before discounts. The cart drawer and checkout say how much more to add, the Place order button is disabled, and the orders API refuses smaller orders. Business (B2B) orders keep their own minimum. |
| 7.4–7.6 | No COD | Settings: maximum COD order value set to ₹0, so cash on delivery is never offered. The shipping policy now says payment is online only. |
| 7.9 | Accounts team, refunds within 3 days | Returns policy: "Our accounts team processes approved refunds within 3 working days…" |
| 9.3 | Same-day dispatch | Shipping policy: most orders packed and dispatched the same working day from Tiruchengode. |
| 9.8 | Returns within 48 hours | Return requests close 48 hours after delivery (was 7 days). The return form wording is updated in English, Tamil and Hindi. |
| 10.1 | Ask for reviews, 5 days after delivery | Settings: review request after 5 days (was 4). |
| 10.9 | 10% off the first order | Welcome pop-up switched on, with the existing WELCOME10 coupon (10% off, minimum ₹499). |
| 7.11 | Settlements to HDFC | Legal → bank name "HDFC Bank". No account number was given, so the bank-transfer details still don't show to B2B buyers. |

## Already built (no change needed)

- Coupons of every type and rule, automatic offers, gift wrap, gift message and sending to another address (6.2–6.4, 6.11).
- Loyalty points, referrals and subscriptions (6.10, 6.12).
- GSTIN on B2B invoices, and the bulk enquiry form (6.8, 6.9).
- WhatsApp and email messages for order confirmed, shipped, delivered, abandoned cart (1 h and 24 h), payment failed, review request and reorder reminder (3.8, 7.8, 8.4, 8.11).
- Back-in-stock "Notify me" (12.4), influencer and affiliate codes (10.10), recipe and blog pages (10.7).
- English and Tamil site (4.10), cookie consent (11.9), and filters by millet, diet, price and pack size (5.9).
- Delivery charges by zone (shipping rules by state or pincode) and pincode checks (9.4, 9.5).
- Staff accounts with full access for Shalini (12.1, 12.2).

## Gaps (not built)

- **Email + password login for customers** (6.5 says "both"). Customers log in with mobile OTP only.
- **PhonePe or GoKwik gateway** (7.1). The store supports Razorpay and Cashfree. Gateway KYC hasn't started (7.2).
- **ST Courier** (9.1). Courier booking is built for Shiprocket. ST Courier would need manual booking or its own integration.
- **Delivery charge by weight** (9.4). Shipping is a flat fee or a fee by zone; product weights are "not noted" (5.6).
- **WhatsApp chatbot menu** (8.6, 8.7) and inbound WhatsApp support. Messages go out only. Meta business verification isn't done (8.2).
- **Minimum 6 months' shelf life at dispatch** (9.10). Batches with expiry dates are tracked, but nothing blocks a short-dated batch.
- **International shipping** (9.11). The client said "later".

## Ask the client

1. **Brand and domain** (decided 13 Dec): the client wrote "Milletsclub" (1.2) and milletsclub.in (3.5), but **Nutri Foodzee stays the main brand**. The store name is not changed. The domain is still to be settled.
2. **GSTIN vs company type**: the GSTIN's PAN (DNQPM1622A) has "P" as its 4th letter, which means an individual or proprietorship. A private limited company's PAN has "C". Invoices show "MM Nutri Foodzee Pvt Ltd". Confirm which business the GSTIN belongs to.
3. **Address**: no pincode or city was written. Tiruchengode was added from answer 9.2. Confirm the full address with pincode.
4. **Customer care hours** (1.7): not given.
5. **Grievance officer**: not asked in the questionnaire, but the footer and privacy policy need one (name plus email or phone).
6. **Hindi**: the client wants English + Tamil. Should the Hindi option be hidden?
7. **Local same-day delivery** (9.6): Tiruchengode looks ticked. Local delivery with own riders is built but switched off. Should it be turned on?
8. **Policies need drafting** (11.3): the policy pages are still draft text for a lawyer to review.
9. **Social links** (10.8): the client said yes but gave no Instagram or YouTube links.
10. **Shipping fee below ₹1,000**: still ₹60.

## Second check, answer by answer (13 Dec)

I went through every page again and checked each answer against the running store.

**Confirmed in the store:** contact, address, GSTIN, FSSAI and bank (footer, product page, invoice); free shipping ₹1,000; no COD; ₹299 minimum; guest checkout off; 48-hour returns; reviews after 5 days; WELCOME10 pop-up. Admin → Settings shows all of these.

**Fixed in this check**
- 7.10 Invoice format: the invoice now has the Nutri Foodzee logo and a "For MM Nutri Foodzee Pvt Ltd / Authorised signatory" block. The returns line says "reported within 48 hours". GST invoice, numbering and print-to-PDF were already there.

**Also already built**
- 9.9 Customer chooses: the return form lets the customer choose a refund or a replacement.
- 12.6 Reports: daily sales, GST (GSTR-1 with credit notes) and best-selling products are on Admin → Reports.
- 9.7 Two delivery attempts: set for local delivery. Courier failed deliveries are handled under Shipments & NDR.
- 7.8 Payment-failed reminder: on (WhatsApp 10 minutes after an unpaid order).

**More gaps**
- 12.5 New-order alerts to staff: **built 13 Dec** (see below).
- 7.3 "All" payment methods: UPI, cards, net banking and wallets work through the gateway. EMI and Pay Later are switched off until the gateway account has them enabled.

**More questions for the client**
- 9.10 vs the product pages: products say "Best before 6 months from manufacture", but the client asked for at least 6 months' shelf life left at dispatch. Both can't be true. Is the total shelf life longer, or did they mean 6 months in total?
- 8.8 Chat and support hours: the client agreed with "10 am–7 pm". Store chat is set to 10 am–6 pm, and customer care hours (1.7) are blank. Confirm the hours.

**Project contacts (not shown on the site)**
- Main contact: Shalini (1.8). She runs orders, products and offers with full access (12.1, 12.2).
- Final approval: M. RajaRajeshwari (1.9). Calls: 93443 08955; WhatsApp: 97905 77015 (1.10).

## New-order alerts to staff (built 13 Dec, answer 12.5)

- **Where to set it:** Admin → Store info & banner → New-order alerts. Tick "Send new-order alerts", then add up to 5 WhatsApp numbers and up to 5 emails. "Save and send a test" sends the latest order as a sample.
- **When it sends:** once per order. Orders with nothing to pay online are alerted straight away; online orders are alerted once the payment arrives. Orders staff enter in the admin are not alerted.
- **What it says:** order number, amount, payment, item count, name and town, plus a link to the order in the admin. The customer's phone and street address are left out.
- **Tested:** test order NFZ-100020 sent nothing while unpaid and exactly one WhatsApp and one email after payment. The form rejects bad numbers and emails, and there are 6 new unit tests.
- **Before launch:**
  - Add the staff numbers and emails. Use a staff mobile, not 97905 77015, which is planned as the WhatsApp API number and can't message itself.
  - Get the WhatsApp template "mc_staff_new_order" approved by Meta.
  - Set the email provider keys.
  - Alerts are switched off until the numbers are added.

## Applied 14 Dec (from the typed-up answers sheet)

- **4.10 English + Tamil:** Hindi is hidden. The language switcher shows English and Tamil only; /hi/... links redirect to the English page, a saved Hindi choice falls back to English, and the sitemap and hreflang tags list English and Tamil only. The Hindi translations stay in the code: add "hi" to `SHOWN_LOCALES` in src/i18n/config.ts to bring it back.
- **8.8 Chat hours 10 am–7 pm:** store chat now shows "online" until 7 pm (setting `chatCloseHour` = 19; default changed too).
- Answers sheet: docs/client/client-questionnaire-answers.xlsx, and online at https://claude.ai/artifact/Vkhsd5pjRznsJaexczth2g.

## Built 14 Dec (the gaps from the answers sheet)

| # | Answer | What was built | Still needed from the client |
|---|---|---|---|
| 6.5 | Login by both mobile OTP and email + password | Customers turn on email + password in My account → Profile, then can log in with it. Mobile OTP stays the main login; a forgotten password is reset by logging in with OTP. Locks for 15 minutes after 5 wrong passwords. | Nothing |
| 7.1 | PhonePe / GoKwik | Superseded: client chose Razorpay (see below). PhonePe was built, then removed the same day. | Razorpay keys |
| 8.6 / 8.7 | WhatsApp chatbot, all options, English + Tamil | Menu bot on the store's WhatsApp number: 1 Shop, 2 Track my order, 3 Offers, 4 Bulk enquiry, 5 Talk to us. Tamil when the customer writes in Tamil or their account is Tamil. "Talk to us" opens a chat in Admin → Store chat; staff replies go back to their WhatsApp. COD YES/NO replies still work. Setting: WhatsApp menu bot. | WhatsApp Cloud API keys and webhook (already listed in Settings → Messaging) |
| 9.1 | ST Courier | Superseded: client chose The Professional Couriers (see below). ST Courier removed from the courier list. | Nothing |
| 9.4 | Delivery fee by weight and zone | The zone fee covers the first weight slab (500 g); each further slab adds a set charge (Settings → Weight slab, Extra per weight slab). | The per-slab charge (₹0 until given) and each pack's weight (5.6) |
| 9.10 | 6 months' shelf life at dispatch | Dispatch is blocked (marking shipped and courier booking) if any pack's batch has fewer days left than Settings → Minimum shelf life; FEFO picks long-dated batches first; the order page flags short-dated packs. | Confirm the number: products say 6 months from manufacture, so 180 days at dispatch is impossible. Left at 0 (off). |
| 9.11 | International shipping: later | Not built, as the client said "later". | Ask when they want it |

Checked: 230 automated tests pass; typecheck and lint clean. In the browser: email login end to end, WhatsApp bot replies in English and Tamil, and a staff chat reply sent back to WhatsApp. Not checked in the browser: the weight fee and the shelf-life block (both are off until the client gives numbers; covered by tests).

### Decided 14 Dec (later the same day)

- **Courier: The Professional Couriers (TPC, tpcindia.com)**, not ST Courier. TPC has no public booking API, so staff book the parcel with TPC (their portal or pickup request), then on the order choose "The Professional Couriers" and enter the consignment number when marking it shipped. The customer gets the number and a "Track on courier site" link to tpcindia.com with a note to enter the number there (TPC has no per-parcel tracking link). Automatic booking and tracking updates would need TPC's own API access (ask TPC) or a paid tracking service such as AfterShip or ClickPost.
- **Payments: Razorpay.** Already built and first by default (Settings → Payment gateway = 0). Needs `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` from the client's Razorpay dashboard, and the webhook URL shown in Admin → Payments added there. PhonePe and ST Courier were removed from the store.

## Missing features built 14 Dec (from the QA checklist's "Missing & partial" tab)

| QA | Feature | Where | Status |
|---|---|---|---|
| QA-086 | Invoice as a PDF, attached to the order-confirmed email | Invoice page → Download PDF; `/invoice/<no.>/pdf` | PDF tested; email needs the Resend key |
| QA-123 | Order SMS (confirmed, shipped, delivered, cancelled) | Settings → Order SMS; ids in Admin → Message templates | Needs DLT-approved MSG91 templates |
| QA-155 | Search suggestions as you type | Header search (desktop and mobile) | Tested |
| QA-162 | "Accounts" staff role | Admin → Staff | Reports, orders, invoices, refunds, credit notes, business accounts; no products, stock or settings |
| QA-163 | Refund limit for Support staff | Settings → Support refund limit per order | 0 = no limit (default) |
| QA-023 | B2B statement download (CSV) | B2B → Orders & statement | Tested |
| QA-024 | Overdue dues reminders (WhatsApp + email) | Settings → Overdue dues reminder (every 7 days) | Tested; runs with the hourly follow-ups job |
| QA-025 | Proforma invoice for a priced quote | B2B → Quotes → Proforma invoice | Tested |
| QA-027 | "Order again" for a past B2B order | B2B order page | Tested |
| QA-078 | Sort by biggest discount | Shop and search | Tested |
| QA-063 | Expected delivery date | Customer order page | Tested |
| QA-058 | Country of origin per product | Admin → Products (default India) | Tested |
| QA-132 | Pick list for selected orders | Admin → Orders → tick orders → Print pick list | Tested; invoices still print one order at a time |

Not built, and why:

- **Need the client's data or a professional:** grievance officer details, real nutrition values and photos, lawyer review of policies, accountant-confirmed HSN/GST rates, native-speaker review of Tamil/Hindi.
- **Need outside accounts or setup:** Meta Conversions API (token), e-way bill / e-invoice API (GSP account), UPI AutoPay (Razorpay subscriptions), live GSTIN lookup (paid GST API), Tally/Zoho live sync, Amazon/Flipkart sync, Redis for rate limits across several servers.
- **Not needed now:** COD items (COD is switched off; prepaid only).
- **Smaller extras left for later:** all built later on 14 Dec; see the next section.

## Later items built 14 Dec

All of these are switched off or empty until the store sets them up, so nothing changes for customers until then.

| QA | Feature | How to turn it on | Status |
|---|---|---|---|
| QA-040 | Full cart page | Always on: `/cart`, and "View full cart" in the slide-out cart | Tested |
| QA-041 | Change pack size in the cart | Always on when a product has more than one pack | Tested |
| QA-050 | Express delivery for chosen pincodes | Admin → Shipping rules → add an express fee and days to a rule | Tested (₹99, 1 day, on a test rule) |
| QA-091 | Home page "Shop by need" tiles | Admin → Home page → Add section → Shop by need | Tested. Starter tiles: For kids, No added sugar, High fibre, Gluten free. Products need matching tags. No "diabetic" tile: that is a health claim. |
| QA-092 | Home page Instagram reels | Admin → Home page → Add section → Instagram reels; paste reel links | Tested. Cards open Instagram; nothing loads from Instagram on our site. |
| QA-022 | B2B bulk discounts by cases | Settings → Bulk discount slab 1–3 (cases and %) | Tested (2% at 10 cases, 4% at 25). Not applied on top of quote prices. |
| QA-021 | B2B part-advance payment | Settings → Part-advance payment (%) and balance days | Tested: advance recorded → order confirmed, balance due in 15 days, with overdue reminders |
| QA-029 | B2B sales contact | Admin → B2B → account → Sales contact name and mobile | Tested: shown in the business portal with WhatsApp and Call |
| QA-030 | Spec sheet and lab report links | Admin → Products → Spec sheet link / Lab report link (https) | Tested: links shown on the B2B order sheet |

Still missing (5) at that point: Meta Conversions API, OTP for high-value COD orders, e-way bill / e-invoice API, Amazon/Flipkart sync, UPI AutoPay renewals. All built later the same day; see the next section.

Questions for the client:

- Which pincodes or cities get express delivery, at what fee and in how many days?
- Bulk discount slabs: how many cases, and what % off?
- Part-advance: what % up front, and how many days for the balance?
- Who is the sales contact for each business account?
- Spec sheets and lab reports: where are the PDFs kept (a cloud drive link per product)?
- Instagram: links to the reels to show, and the profile link.

## Last missing items built 14 Dec

The QA checklist now has nothing marked Missing. These five need an outside account to work fully.

| QA | Feature | What works now | What it needs |
|---|---|---|---|
| QA-013 | Meta Conversions API | Server-side Purchase event once an order is paid, with the same event id as the browser pixel, so each order is counted once. Only for customers who accepted analytics cookies; phone and email are hashed; the browser details stored for it are deleted once sent. | `META_CAPI_TOKEN` from Meta Events Manager, plus the Pixel id in Admin → Store content |
| QA-054 | Code for high-value COD | Settings → COD code at or above (₹). Orders at or above it need an SMS code sent to the delivery number; not asked when it's the customer's own login number. Tested. | COD switched back on, and an MSG91 DLT template (`MSG91_COD_OTP_*`; the login one is used until then) |
| QA-071 | E-way bill / e-invoice | Admin order page → E-way bill file and E-invoice file (government JSON formats) to upload on the portals; then save the numbers on the order. Tested. | The real warehouse address (`SHIP_FROM_*`). Generating straight from the admin needs a GSP account (Masters India, ClearTax, IRIS…) |
| QA-103 | Amazon / Flipkart | Admin → Shopping feed → Amazon and Flipkart stock & price files, with a stock buffer and optional mark-up (Settings). Tested. | Upload daily. Pulling marketplace orders in needs the Amazon SP-API and Flipkart API apps |
| QA-166 | UPI AutoPay renewals | The first subscription box sets up a UPI AutoPay mandate; renewals are charged on it and confirmed by webhook; a failed debit sends the usual pay link. Test-mode renewals checked. | Razorpay to enable UPI AutoPay, the webhook events listed in `.env.example`, then `RAZORPAY_AUTOPAY=1`. Not testable without the live account. |

Questions for the client:

- Should COD come back for some orders? If yes, from what order value should the SMS code be asked?
- Which GSP (if any) do you use for e-invoices and e-way bills, or will staff upload the files?
- Are the products listed on Amazon or Flipkart already, with the same SKUs as the website?
- Do you want UPI AutoPay for subscriptions (Razorpay needs to switch it on)?

## The 2 "Bug found" items fixed 14 Dec

Both were placeholders shown to customers. They are now hidden, so the QA checklist has no "Bug found" left. Both still need the client's real details, so they are marked Partial.

| QA | Before | Now | Still needed from the client |
|---|---|---|---|
| QA-059 | Privacy policy and footer said "Grievance officer details: [to be added]" | Until an officer is saved, the policy sends complaints to the complaints form, the store email and phone (acknowledged in 48 hours, answered in 30 days). The footer links there as "Complaints and grievances". Admin shows a "Grievance officer not set" alert. | Grievance officer's name, designation, email and phone (Admin → Store info → Grievance officer). Required by the Consumer Protection (E-Commerce) Rules before launch. |
| QA-138 | Product pages showed "— g" for every nutrient | Rows without a number are never shown. With none, the page says "Nutrition values are printed on the pack label". The compare page shows "–". Admin lists the 13 live products without values and shows an alert. | Nutrition per 100 g from each pack label, typed into each product (Admin → Products). |

## The other 3 open bugs closed 14 Dec

- **COD not offered on a ₹189 order:** couldn't reproduce it. There is no COD minimum. With COD switched on, the same cart got COD both from the server and on the checkout screen. COD stays switched off (prepaid only), and the ₹299 minimum order now blocks a ₹189 cart anyway.
- **Only 1 of the test files ran:** `npm test` now runs all 249 tests.
- **The app broke after the folder was copied over AirDrop:** `npm run dev`, `build` and `start` now first clear macOS's quarantine mark from `node_modules` and rebuild the Prisma engine if it's missing (`scripts/setup/check-install.mjs`).

The only bug row still open is the nutrition values, which need the real pack-label numbers from the client.

## Partial items finished 15 Dec (QA checklist "Missing & partial" tab)

All tested on the local store; the test data was removed afterwards.

- **Import past orders and reviews (QA-119):** Admin → Import → Orders (Shopify order export) and Reviews (Judge.me export). Old orders show on the customer's account under "Orders from our old website" and in admin.
- **Bulk invoices (QA-132):** Orders → tick orders → "Print invoices (PDF)", one invoice per page.
- **Quote PDF (QA-145):** "Download PDF" on a priced quote, in the business portal and in admin.
- **Expiry report and clearance (QA-109, QA-096):** Inventory → Expiry report (30/60/90/180 days, CSV too). "Start clearance" puts a % off offer on that pack, limited to the batch's stock.
- **Shared rate limits (QA-159):** set `RATE_LIMIT_STORE=db` when the store runs on more than one server.
- **B2B order file upload (QA-019):** CSV or Excel .xlsx on the business order sheet.
- **B2B delivery sites (QA-028):** businesses save warehouses/outlets and pick one per order. Sites must be in the registered state (GST).
- **B2B part shipments (QA-133):** staff can split a business order on credit (nothing paid yet) or fully paid.
- **"3 for ₹299" offers (QA-135):** new offer type "N for ₹X (fixed price)" in Admin → Offers.
- **Age-group filter (QA-076):** separate "Age group" filter; tag products age-toddlers, kids, age-teens, age-adults or age-seniors, only as the label says.
- **Newsletter and WhatsApp opt-in (QA-093):** footer email sign-up with confirm-by-email and unsubscribe; list in Admin → Customers → Newsletter sign-ups. **Change to note:** WhatsApp offers are now opt-in for new sign-ups (an unticked box at login). Existing customers are unchanged. Tell us if you prefer the old opt-out way.
- **Support tickets (QA-168):** Admin → Support tickets: numbers (T-1001…), category, priority with reply-time targets (Urgent 1 h, High 4 h, Normal 24 h, Low 48 h), assignee, linked order, staff notes, "Log a call or email".
- **COD ₹189 (QA-051):** could not be reproduced; closed. Retest once COD is switched on.

Still open because they need you or outside accounts: real nutrition values and photos, grievance officer, lawyer and accountant reviews, native-speaker translation review, GSTIN portal lookup, GSP (e-way bill API), Amazon/Flipkart order APIs, Zoho/Tally live sync, and the live keys (Razorpay, MSG91, Resend, Meta).

---

## 16 Dec 2026 — Accounts module, e-way bill, Amazon/Flipkart

**Client said:** wants e-way bills; used Shopify before and Excel for accounts; wants an accounts software built for them, like Zoho Books; does not sell on Amazon or Flipkart.

### Accounts (like Zoho Books) — built, Admin → Accounts
- **Who can use it:** Admin, Manager and the Accounts staff role. Only an admin changes the start / lock dates.
- **Automatic (no typing):** sales invoices and credit notes (with CGST/SGST/IGST), online payments and refunds, Razorpay payouts with fees and GST on fees, COD collected on delivery, business (B2B) payments, wallet and gift cards, received purchase orders (with input GST) and supplier payments.
- **Typed by staff (vouchers):** Expense (rent, salary, packaging, ads… with GST credit when the supplier's GSTIN is on the bill), Payment, Receipt, Contra (bank ↔ cash, COD remitted by courier), Journal. Wrong entry → cancel and enter again; cancelled ones stay listed.
- **Bank:** upload the bank statement (Excel or CSV from net banking); lines are matched to the books by amount and date; the rest become vouchers in one click. Re-uploading skips lines already there.
- **Reports, each with an Excel download:** Profit & loss, Balance sheet, Trial balance, Ledger (any account, or one supplier / business), Day book, GST payable by month, Who owes us / whom we owe.
- **Settings:** books start date (default 1 Apr 2026), lock date after a month is filed, closing stock value (typed, or worked out from batch costs).
- The Tally / Zoho export files in Credit notes & exports are still there for the auditor.

**What the client must give to start:** the closing figures from their Excel books on the start date — bank balance(s), cash in hand, stock value, what each supplier is owed, what each business owes, loans, capital. Enter them in Accounts → Chart of accounts (opening balances). Their CA should check the chart of accounts once.

### E-way bill
- Already: e-way bill JSON for one order (order page).
- **New:** Orders → tick orders → **E-way bills (bulk file)** → one file for the portal's bulk upload (ewaybillgst.gov.in → e-Waybill → Generate Bulk). Then type the e-way bill numbers on the orders.
- **Making e-way bills from the admin without the portal** needs an account with a GST Suvidha Provider (ClearTax, Masters India or IRIS — paid). Client to choose one and share sandbox login; placeholders are in `.env.example`.

### Amazon / Flipkart
Not needed — marked "Not needed" in the QA sheet (QA-103).

---

## 16 Dec 2026 — More languages

**Asked:** add Hindi, Telugu, Malayalam and Kannada to the site.

- The store is now in **6 languages**: English, தமிழ், हिन्दी, తెలుగు, മലയാളം, ಕನ್ನಡ (web addresses /ta, /hi, /te, /ml, /kn).
- Customers pick the language from the drop-down in the header (desktop) or at the bottom of the menu (mobile); the choice is remembered.
- All site text (menus, product pages, cart, checkout, account, emails shown on screen, privacy text) is translated. Category names are translated too.
- **Product descriptions, ingredients and allergens** for Telugu, Malayalam and Kannada must be typed in Admin → Translations (they show in English until then). Ingredients and allergens must match the pack label word for word.
- **Before launch:** every translation is a draft. A native speaker of each language should read the site once and send corrections.
- **Image needed from you:** the small icon for the language button (`public/brand/icons/ui-language.webp`, 256×256, transparent, "millet world" 3D style). Until it's added the button shows only the language name.
