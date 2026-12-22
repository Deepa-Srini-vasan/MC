# Admin panel walk-through: difficulties found (22 Dec 2026)

Tested in the browser as a real store admin would use it, signed in as the local test admin, on a laptop-size screen (1024 px) and a phone-size screen (375 px). All test changes were made on local test data, and the database was restored afterwards.

**Coverage**
- **All 103 admin pages** were opened while signed in. Every page loaded without an error, each in under 0.1 seconds.
- **Daily jobs done step by step:** dashboard and alerts, the welcome tour, confirming a cash-on-delivery order, printing the invoice, packing slip and label, packing by scanning, shipping with a hand-entered AWB, approving a return and recording a refund, taking a phone order, reviews, adding a new product with a pack size and stock, settings, staff roles, and phone-size use.
- **Not walked through step by step** (pages open fine, but their forms were not used): B2B accounts and quotes, Books (accounting), campaigns and broadcasts, home page builder, landing pages, local delivery and riders, subscriptions, warehouses and transfers, production and purchase orders, CSV import, translations, email and WhatsApp templates, push notifications.

---

## 1. Bugs (something breaks)

**Status (branch `fix-admin-bugs`):** B1, B2, B4 and B5 are fixed, and so is the COD confusion from F2/F10 (the settings page warns when COD is off, and phone orders say why COD isn't offered). Settings on/off and choice values are now menus. **B3:** could not be reproduced later. It never appeared in development or in a production build with React's detailed errors, and the page HTML always matched the server's exactly, so it was most likely a timing effect of the test browser, not an app fault. **Dates:** the server now runs in India time (`src/instrumentation.ts`), so admin pages, invoices and emails show India time even on a host set to UTC.

| # | Where | What happens | Fix |
|---|---|---|---|
| B1 | Product → Pack sizes & prices | Entering a selling price higher than the MRP **crashes the page** ("This page ran into a problem"), and everything typed is lost. The server has the right check, but it throws an error instead of showing a message. | Return the message to the form: "Price can't be more than MRP". |
| B2 | Product form → URL slug | The slug's check pattern `[a-z0-9-]+` is invalid in current browsers (console: "not a valid regular expression"), so the browser ignores it. Capitals and spaces aren't stopped. | Use `[a-z0-9\-]+`, or make the slug from the name automatically (see F7). |
| B3 | Order page (seen on phone) | Browser console shows React error #418 (the page HTML differs between server and browser), usually from a date/time printed in two different time zones. The page still works. | Print dates in India time on both sides. |
| B4 | Settings → Save | Values are saved with **no range check**: "Guest checkout (1 = on, 0 = off)" accepts 5 or 0.5, "Courier choice (0–3)" accepts 7, risk scores accept 500. | Check each setting's allowed values (better: use switches and menus, see F1). |
| B5 | Invoice, order list, order page | The internal code **"NOT_DUE"** is shown, including on the printed tax invoice the customer receives ("Cash on delivery · NOT_DUE"). | Show plain words ("Pay on delivery") or nothing. |

## 2. Hard to use (slows staff down or causes mistakes)

| # | Where | Difficulty |
|---|---|---|
| F1 | **Settings** | 101 settings on one 7,300 px page with **one Save button at the very bottom**. 26 of them are number codes instead of switches or menus ("Partial COD (0, 1 or 2)", "Payment gateway first (0 = Razorpay, 1 = Cashfree)"). There is no "Saved" message, and no warning if you leave without saving. |
| F2 | **Settings → COD** | "0" means opposite things: "Minimum order 0 = no minimum" but "**Max order value for COD 0 = COD off**". In this local copy COD was off for every order because of that, and nothing on screen said so (see F10). |
| F3 | Orders list (laptop) | The filter panel and 8 bulk-action buttons fill the first screen. The table is wider than its box, so the **Status and Total columns are hidden** unless you scroll sideways. |
| F4 | Order → status buttons | After "Mark as confirmed" there's no message, and the **next button ("Mark as packed") appears in the same spot**. A double-click confirms and packs in one go. |
| F5 | Order → COD confirmation | Staff are told to confirm COD orders by phone or WhatsApp, but the customer's number is plain text, with **no tap-to-call or WhatsApp button**. |
| F6 | Shipping | With the courier account not connected, "Book courier", "Book selected" and "Compare couriers" still show, and the error appears only after clicking. The manual AWB box is only on each order page, and the Shipments page doesn't point to it. The hint "Leave both blank to book through the courier integration" is wrong when there is no integration. |
| F7 | **Add product** takes 3 screens | (1) The New product form has 41 fields with required ones not marked; the browser reports missing ones one at a time; the **URL slug must be typed by hand**; there is no price, pack size or stock; and the photo box says "or upload one above" but there's no upload until after saving. (2) **Pack sizes & prices** is at the very bottom of a 3,700 px page. (3) Stock is on a separate Inventory page. |
| F8 | New product: "Live on store" ticked by default | A product with no price or photo goes live at once. It's hidden from the shop list, but its own page is public and shows "Product photos will replace this illustration." |
| F9 | Inventory page | One 8,300 px page listing every pack size with its forms, and **no product search**. Expiry isn't calculated from the product's shelf life. There's no warehouse choice when receiving stock (it went to MAIN with 2 warehouses set up). The date boxes are too narrow to show the full date. |
| F10 | Phone order: COD message | The pincode line says "COD available" while the summary says "Cash on delivery isn't available for this order", without saying why, and COD stays selected. |
| F11 | One-click permanent delete, no "are you sure?" | **Reviews**, order tags, website redirects, Books closing-stock values. (Most other deletes do ask.) |
| F12 | Reviews | Only Approve or Delete: no reply to the customer, no "hide", no filter. |
| F13 | Pack orders (scan) | After loading an order, the product box isn't focused, so the **first barcode scan is lost**. There's no quantity shortcut: 24 units means 24 scans. |
| F14 | Welcome tour | Steps 2–5 show their box **above the top of the screen** (only Back/Next are visible), and step 17 is cut at the bottom. The tour lists 5 staff roles, but there are 7 (Accounts and Delivery rider are missing). |

## 3. Confusing words and numbers

- **Staff phone numbers instead of names in history:** "Shipped by 9000000001", "Decided by 9000000001", "checked by 9000000001".
- **Same customer, two names:** "Karthik (test)" in the returns list (the name on the old order) but "Priya (test)" on the return page (the account name).
- **Dashboard numbers don't match:**
  - "Orders ready to pack 7" vs "Order progress · To pack 3" (this month only).
  - The bell says "29 things waiting", but the To-do list shows 15; the other 14 (missing nutrition values, no grievance officer) are only in the bell.
  - The To-do list's "View all" goes to Orders, not to a task list.
- **"−0% vs ₹0 last month"** when there were no sales last month. "New" would be clearer.
- **"Welcome back, Store!"** (first word of "Store Admin"). On a phone this greeting is printed over the banner picture and hard to read.
- **Unexplained terms:** "Ships from MAIN 3", "Net g / Ship g", NDR, RTO, AWB.
- **Cancel reasons** are written for customers ("Found it cheaper elsewhere"). There's nothing for staff such as "customer not reachable", "fake order" or "out of stock".
- **A UPI payment taken by phone shows as "Online"**, which reads like a website payment.
- **Phone order rules:**
  - the order went through below the store's ₹299 minimum, with no warning to staff;
  - addresses from the customer's past orders aren't offered;
  - the city isn't filled from the pincode on this computer, because the pincode list isn't imported (`npm run pincodes:import`).
- **Refund reference (UTR) box** isn't marked as required. The rule only shows after clicking (it is enforced correctly).
- **Courier name is free text,** so "DTDC" and "dtdc" count as different couriers in the reports.

## 4. Phone-size use

- The dashboard, order page, returns and packing screens work on a phone, and the menu opens from the ☰ button.
- **Tables on a phone:** the order items table hides Qty and Amount until you swipe sideways, and the same happens on other tables.

## 5. What worked well

- Every page loads fast, and the side menu is grouped clearly (Accounts, Orders, Catalogue, Customers, Store).
- **Packing by scan:** a wrong item is caught at once ("NFZ-0003 is not in this order. Put it back."), with a progress bar and a clear next step.
- **Returns:** the reason and photos are shown, "no pickup" is suggested for cheap damaged food, the refund amount is pre-filled, and a **GST credit note is made automatically**.
- **Phone orders:** 4 clear steps, product search shows price and stock, and the pincode shows the state and delivery days.
- **Printouts:** the tax invoice, packing slip and shipping label look professional.
- **Safety and clarity:** shipping without an AWB is blocked with a clear reason, and refunds require a transaction reference.
- **Staff & roles:** explains in plain words what each of the 7 roles can see and do.

## Suggested order to fix

1. **B1** (price-above-MRP crash), **B5** (NOT_DUE on invoices) and **F2** (the COD "0" setting): customers or money are affected.
2. **F1 / B4:** turn Settings into sections with switches and menus, each section with its own Save and a "Saved" message.
3. **F7 / F8 / F9:** one guided "Add product" flow covering details, pack size and price, photo and opening stock, saved as hidden until it's complete. Add a search to Inventory.
4. **F3, F4, F5, F11, F13:** small changes with a big daily effect (columns, success messages, call buttons, delete confirmations, scanner focus).
5. The wording fixes in section 3, and the tour fix (F14).

---

## Re-test after the fixes (22 Dec 2026, afternoon)

Done on `main` after PRs #2 and #3 were merged, on local test data that was restored afterwards.

**Still good**
- All 74 admin pages checked (menu pages plus one detail page of each kind) open with no errors, each in under 0.07 s.
- B1, B2, B4, B5 and the COD messages work as fixed:
  - a price above MRP shows a message, and a valid pack size saves with "Pack size added.";
  - wrong settings are refused, and a correct save shows "Saved 1 change.";
  - no raw payment codes appear anywhere;
  - the COD warning goes away once COD is turned on.
- Daily jobs work end to end:
  - a phone order (NFZ-100057, COD, ₹408) was created, then packed by scan (the wrong item was refused), shipped with a hand-entered AWB and delivered, at which point COD turned to "Paid";
  - return RET-10002 was approved with no pickup and refunded with a UTR, creating credit note CN/2026-27/0004.
- Dates show India time.

**New small findings** (all fixed on branch `admin-retest-fixes`, see below)
- **Leftover number codes in three settings hints:** Guest checkout, Partial COD and Courier choice are menus now, but their hints still say "1 lets…", "0 = never…". Also, "Risk score that needs an advance" refers to "partial COD set to 1".
- **Failed attempts saved in order history:** after "Mark as shipped" with no AWB, the error is also saved in the history as a "Packed · Could not ship…" line.
- **Returns list shows raw payment codes:** the list shows "ONLINE" / "COD" instead of words.
- **Pickup default doesn't fit an unconnected courier:** the return approval form selects "Book a reverse pickup with the courier now" by default, even though no courier is connected.

**Still open from the first pass (not part of the fixes)**
- ~~F13: the packing scan box loses focus after an order loads.~~ Fixed on `admin-retest-fixes`.
- Phone orders don't offer the customer's past addresses.
- History shows staff phone numbers instead of names, and return history has duplicate lines.
- Tables need sideways scrolling on a phone (the orders list is about 3 screens wide).

**Fixed on branch `admin-retest-fixes`**
- The Guest checkout, Partial COD, Courier choice and COD risk-score hints use the menu words instead of number codes.
- When courier booking isn't connected, the ship form asks for the courier and AWB (both required) and says why. Shipping with them blank can no longer save a failed attempt in the order history.
- The returns list shows "Online" / "Cash on delivery".
- When courier booking isn't connected, "Book a reverse pickup" is greyed out with the reason, and "Pickup already arranged" is selected instead.
- The packing scan box gets the cursor back after an order loads or is packed.
