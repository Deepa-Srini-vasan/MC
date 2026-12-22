import { getSettings } from "@/lib/core/settings";
import { saveSettings } from "../../actions";
import { pageGuard } from "../guard";

export const metadata = { title: "Settings" };

export default async function Settings() {
  await pageGuard("settings");
  const s = await getSettings();
  const rows: [keyof typeof s, string, string][] = [
    ["minOrderPaise", "Minimum order (₹)", "Smallest order (item value before discounts) customers can place online. 0 = no minimum. Business orders use the B2B minimum below."],
    ["guestCheckoutOn", "Guest checkout (1 = on, 0 = off)", "1 lets shoppers order without logging in (online payment only). 0 means everyone logs in with their mobile number and OTP."],
    ["freeShippingAbovePaise", "Free shipping above (₹)", "Orders at or above this value (after coupons) ship free."],
    ["shippingFeePaise", "Shipping fee (₹)", "Charged below the free-shipping value."],
    ["shippingSlabGrams", "Weight slab (grams)", "For delivery fees by weight: the shipping fee (or a location rule's fee) covers the first slab of this weight, packaging included."],
    ["shippingPerSlabPaise", "Extra per weight slab (₹)", "Added for each further slab or part of one. 0 = the same fee whatever the parcel weighs."],
    ["codFeePaise", "COD fee (₹)", "Added when the customer chooses cash on delivery."],
    ["codMaxOrderPaise", "Max order value for COD (₹)", "Above this, only online payment is offered. 0 turns cash on delivery off."],
    ["prepaidDiscountPaise", "Discount for paying online (₹)", "Taken off orders paid fully online at checkout. COD shoppers see “save ₹X by paying online”. 0 turns it off."],
    ["partialCodMode", "Partial COD (0, 1 or 2)", "Ask for a small advance online on COD orders: 0 = never, 1 = only on risky orders, 2 = on every COD order."],
    ["partialCodAdvancePaise", "COD advance (₹)", "Paid online to confirm a COD order; the rest is collected on delivery."],
    ["partialCodAdvancePct", "COD advance (% of order)", "0 = always use the fixed advance above. Otherwise the advance is the larger of the fixed amount and this percentage."],
    ["codRiskAdvanceScore", "Risk score that needs an advance (0–100)", "With partial COD set to 1, orders scoring this or more pay an advance. See COD risk."],
    ["codRiskBlockScore", "Risk score that turns off COD (0–100)", "Orders scoring this or more can only be paid online."],
    ["codReminderHours", "COD reminder after (hours)", "Unconfirmed COD orders get one more “reply YES to confirm” WhatsApp after this long. 0 = no reminder."],
    ["codAutoCancelHours", "Cancel unconfirmed COD after (hours)", "COD orders still not confirmed are cancelled and their stock freed. Customers confirm by replying YES on WhatsApp, or staff confirm in Orders. 0 = never."],
    ["giftWrapEnabled", "Gift wrapping offered (1 = on, 0 = off)", "Shows a “gift wrap this order” option at checkout. Gift messages and price-free packing slips are always available."],
    ["giftWrapPaise", "Gift wrap fee (₹)", "Added when the customer chooses gift wrapping. 0 makes it free. Taxed at the shipping GST rate."],
    ["minShelfLifeDays", "Minimum shelf life at dispatch (days)", "Orders can't ship with a pack that has fewer days left before expiry; fresher batches are picked first. 0 = no minimum (6 months ≈ 180)."],
    ["shippingGstPct", "GST on shipping (%)", "Used for the shipping and gift-wrap lines on invoices."],
    ["b2bMinOrderPaise", "B2B minimum order (₹)", "Smallest bulk order a business can place online."],
    ["b2bDueReminderDays", "Overdue dues reminder (every N days)", "Businesses get a WhatsApp and email when a credit order is past its due date, repeated every this many days until paid. 0 = off."],
    ["b2bAdvancePct", "Part-advance payment (%)", "Lets businesses pay this share of an order by bank transfer to confirm it, and the rest later. 0 = option off."],
    ["b2bAdvanceBalanceDays", "Part-advance: balance due in (days)", "Days after the advance is received; reminders go out when it is overdue."],
    ["b2bSlab1Cases", "Bulk discount slab 1: from cases", "Cases of one pack on a business order for slab 1."],
    ["b2bSlab1Pct", "Bulk discount slab 1: % off", "Discount on the tier price at slab 1 (0 = off). The highest slab reached applies; quote prices are never discounted again."],
    ["b2bSlab2Cases", "Bulk discount slab 2: from cases", "Cases of one pack on a business order for slab 2."],
    ["b2bSlab2Pct", "Bulk discount slab 2: % off", "Discount on the tier price at slab 2 (0 = off). The highest slab reached applies; quote prices are never discounted again."],
    ["b2bSlab3Cases", "Bulk discount slab 3: from cases", "Cases of one pack on a business order for slab 3."],
    ["b2bSlab3Pct", "Bulk discount slab 3: % off", "Discount on the tier price at slab 3 (0 = off). The highest slab reached applies; quote prices are never discounted again."],
    ["b2bFreightPaise", "B2B freight charge (₹)", "Charged on bulk orders below the free-freight value."],
    ["b2bFreeFreightAbovePaise", "B2B free freight above (₹)", "Bulk orders at or above this value ship free."],
    ["ewayBillAbovePaise", "E-way bill required above (₹)", "Orders above this need an e-way bill number before shipping."],
    ["tierDiscountDistributor", "Distributor default discount (%)", "Used when a product has no distributor price set."],
    ["tierDiscountRetailer", "Retailer default discount (%)", "Used when a product has no retailer price set."],
    ["tierDiscountCorporate", "Corporate default discount (%)", "Used when a product has no corporate price set."],
    ["tierDiscountInstitution", "Institution default discount (%)", "Used when a product has no institution price set."],
    ["subscriptionDiscountPct", "Subscribe & save discount (%)", "Applies to new subscriptions. Existing ones keep their discount."],
    ["loyaltyEarnPct", "Points earned (% of order)", "Points given on delivered retail orders. 1 point = ₹1."],
    ["loyaltyMaxRedeemPct", "Max points use (% of order)", "Most of an order that can be paid with points."],
    ["loyaltyMinRedeemPoints", "Minimum points to redeem", "Customers need at least this many points to use them."],
    ["pointsExpiryDays", "Points expire after (days)", "Unused points expire this long after they were earned."],
    ["referralFriendDiscountPaise", "Referral: friend's discount (₹)", "Off a new customer's first order with a referral code."],
    ["referralMinOrderPaise", "Referral: minimum first order (₹)", "Smallest first order the referral discount applies to."],
    ["referrerRewardPoints", "Referral: points for referrer", "Given when the friend's first order is delivered."],
    ["reviewPhotoPoints", "Points for a photo review", "Given when a review with a photo is approved. 0 turns it off."],
    ["birthdayPoints", "Birthday bonus points", "Given on a customer's birthday each year if they've added it to their profile. 0 turns it off."],
    ["tierSilverPaise", "Silver tier: 12-month spend (₹)", "Delivered retail spend in the last 12 months (refunds taken off) to become Silver."],
    ["tierGoldPaise", "Gold tier: 12-month spend (₹)", "Spend to become Gold. Keep it above Silver."],
    ["tierPlatinumPaise", "Platinum tier: 12-month spend (₹)", "Spend to become Platinum. Keep it above Gold."],
    ["tierSilverEarnPct", "Silver points rate (% of normal)", "100 = normal points, 125 = 1.25× points on delivered orders."],
    ["tierGoldEarnPct", "Gold points rate (% of normal)", "150 = 1.5× points."],
    ["tierPlatinumEarnPct", "Platinum points rate (% of normal)", "200 = double points."],
    ["tierGoldFreeShipPaise", "Gold free delivery above (₹)", "Gold members' lower free-delivery value (used only if below the normal one). 0 = same as everyone. Platinum always ships free."],
    ["cartReminder1Hours", "First cart reminder after (hours)", "WhatsApp reminder for carts left without ordering."],
    ["cartReminder2Hours", "Second cart reminder after (hours)", "Last reminder; no more are sent after this."],
    ["reviewRequestDays", "Ask for a review after delivery (days)", "WhatsApp asking for a review of products the customer hasn't reviewed yet, once per order. Not sent to customers who opted out of offers. 0 turns it off."],
    ["reorderReminderDays", "Reorder reminder after delivery (days)", "“Running low?” WhatsApp with a Buy again link, once per order. Skipped if they've ordered again or have a subscription, or opted out of offers. 0 turns it off."],
    ["payReminderMinutes", "Unpaid order reminder after (minutes)", "If an online payment isn't completed, a WhatsApp with the pay link this many minutes after the order, while the items are still held (unpaid orders are cancelled after 30 minutes). Between 1 and 25; 0 turns it off. Not sent if they've already ordered again."],
    ["payLapsedMessageOn", "“Order not placed” message (1 = on, 0 = off)", "When an unpaid order is cancelled after 30 minutes, a WhatsApp saying nothing was charged, with a Buy again link. Not sent if they've already ordered again."],
    ["welcomeMessagesOn", "Welcome messages for new accounts (1 = on, 0 = off)", "A WhatsApp welcome and the Welcome email (if they gave an email) shortly after someone creates an account. Edit the emails in Customers → Email templates and the WhatsApp welcome in Customers → Message templates. Not sent to people who opted out of offers or to business buyers. Only new accounts: turning it on never messages existing customers."],
    ["welcomeDelayMinutes", "Send the welcome after (minutes)", "Wait after sign-up so people have time to add their name and email. The job runs hourly, so it can be up to an hour later."],
    ["welcomeFollowupDays", "Welcome follow-up email after (days)", "The Welcome follow-up email, only to people who still haven't ordered. 0 turns it off."],
    ["socialProofOn", "Social proof on products (1 = on, 0 = off)", "Shows “N bought in the last 30 days” (10 or more paid orders, updated every 10 minutes) and “Only N left” (5 or fewer in stock) on product cards and pages. Always real numbers, never made up."],
    ["customerCancelOn", "Customers can cancel their own orders (1 = on, 0 = off)", "Lets a customer cancel from their order page until it is packed, with a reason. Paid orders can take an instant refund to their Nutri Foodzee wallet or wait for a refund to their original payment. Business and credit orders always need to contact you."],
    ["customerAddressChangeOn", "Customers can change the delivery address (1 = on, 0 = off)", "Lets a customer change the delivery address until the order is packed or a courier is booked. Only to an address in the same state (GST) with the same delivery charge."],
    ["recommendationsOn", "Product suggestions (1 = on, 0 = off)", "Shows “Frequently bought together” on product pages and up to 3 “goes well with” suggestions in the cart and at checkout, from what customers bought together in the last 180 days, your picks on each product page, then best-sellers. Never shown to business buyers."],
    ["orderAutoTagsOn", "Automatic order tags (1 = on, 0 = off)", "Tags new orders First order, VIP, Gift, Subscription, B2B, Local delivery, High value and Possible duplicate, so you can filter the orders list by them. Colours and names are on Orders → Tags."],
    ["highValueOrderPaise", "“High value” tag at or above (₹)", "Orders with a total at or above this get the High value tag."],
    ["codOtpAbovePaise", "COD code at or above (₹)", "Cash on delivery orders at or above this need a one-time code sent by SMS to the delivery number (not asked when it is the customer’s own login number). 0 = off."],
    ["marketplaceStockBuffer", "Marketplace stock buffer (units)", "Held back per pack in the Amazon and Flipkart stock files, so the website keeps some stock."],
    ["marketplaceMarkupPct", "Marketplace price mark-up (%)", "Added to website prices in the marketplace files to cover commission (never above MRP). 0 = same price."],
    ["marketplaceHandlingDays", "Marketplace dispatch time (days)", "Sent to Amazon as handling time."],
    ["vipPriorityOn", "VIP orders start at high priority (1 = on, 0 = off)", "VIP = Gold or Platinum loyalty tier, or lifetime delivered spend at or above the Platinum threshold. High-priority orders come first on Pack orders."],
    ["duplicateWindowMinutes", "Duplicate order check (minutes)", "Flags an order as a possible duplicate when the same customer (or the same delivery phone and pincode) placed a near-identical order this many minutes before. Flagged COD orders can't be bulk-confirmed until checked. 0 turns it off."],
    ["courierRule", "Courier choice (0, 1, 2 or 3)", "Which courier company takes each parcel when you book: 0 = Shiprocket's recommendation, 1 = cheapest, 2 = fastest, 3 = best value (the cheapest of those within a day of the fastest). Couriers you blocked on Shipments are always left out, and so are couriers that don't collect cash on COD orders."],
    ["courierMaxRtoPct", "Skip couriers with RTO above (%)", "Leaves out a courier when more than this share of our parcels with it came back (RTO) in the last 90 days, once it has carried 10 or more. 0 turns it off. See Courier performance on Shipments."],
    ["googleFeedOn", "Shopping feed (1 = on, 0 = off)", "Your product list for Google Merchant Center and Meta catalogues at /feeds/google.xml. See Catalogue → Shopping feed for the link and products it leaves out."],
    ["emiOn", "Show EMI estimates (1 = on, 0 = off)", "Shows “EMI from ₹X/month” on product pages and at checkout for amounts at or above the minimum below. Turn on only after EMI is enabled on your Razorpay account; Razorpay shows the real plans when the customer pays online."],
    ["emiMinPaise", "EMI shown from (₹)", "Card EMI usually starts at ₹3,000. Lower amounts show no EMI line."],
    ["emiRatePct", "EMI estimate interest (% a year)", "Used only to estimate the monthly figure. The customer's bank sets the real rate, which the store says next to every estimate."],
    ["payLaterOn", "Mention Pay Later (1 = on, 0 = off)", "Says “Pay Later available” on product pages and at checkout. Turn on only after Pay Later is enabled on your Razorpay account."],
    ["productionSalesDays", "Production planning: sales look-back (days)", "How many days of sales Production planning averages to work out daily sales of each pack. 7–180."],
    ["productionLeadDays", "Production planning: days to make a batch", "Days from planning a run to stock on the shelf. Packs with less cover than this are marked Urgent."],
    ["productionCoverDays", "Production planning: stock to aim for (days of sales)", "Suggested quantities top each pack up to this many days of sales after the run, never more than it sells in half its shelf life."],
    ["paymentGateway", "Payment gateway first (0 = Razorpay, 1 = Cashfree)", "Which gateway customers get when both have keys set up. If it can't open a payment, the pay page offers the other one. With only one set up, that one is used. See Payments for status."],
    ["paymentGatewayChoice", "Let customers choose the gateway (1 = on, 0 = off)", "Shows a button for each gateway that's set up on the pay page, the one above first."],
    ["pushOn", "Browser push notifications (1 = on, 0 = off)", "Shoppers can allow notifications from the site on their phone or computer (button on the order page and My account). Needs VAPID keys in production; send offers from Admin → Push notifications."],
    ["pushOrderUpdates", "Order updates by push (1 = on, 0 = off)", "Signed-in customers who allowed notifications also get a push when their order is confirmed, packed, shipped, delivered, cancelled or refunded (in addition to WhatsApp and email)."],
    ["productApprovalOn", "Product approval (1 = on, 0 = off)", "Managers can still edit hidden products freely, but making a product or pack size live, changing a live product’s details or photo, and changing live prices wait for an admin to approve them (Products → Approvals). Admins’ own changes go live at once."],
    ["oneTapOn", "One-tap checkout (1 = on, 0 = off)", "Signed-in customers with a saved address get a “Buy now” button on product pages and in the cart: the order goes to their default address, paid as last time (cash on delivery only if still allowed), with no coupon, points or wallet. Everyone can still use the full checkout."],
    ["chatOn", "Chat on the store (1 = on, 0 = off)", "A chat button on every store page. Visitors see answers from your Store FAQ as they type, and can send you a message. Answer them in Customers → Store chat."],
    ["whatsappBot", "WhatsApp menu bot (1 = on, 0 = off)", "Customers who message the store's WhatsApp number get a menu (Shop, Track my order, Offers, Bulk enquiry, Talk to us) in English or Tamil. \"Talk to us\" opens a chat in Store chat, and your replies there go back to their WhatsApp. Needs the WhatsApp webhook set up (see Settings → Messaging)."],
    ["orderSms", "Order SMS (1 = on, 0 = off)", "Also texts the customer when an order is confirmed, shipped, delivered or cancelled. Each needs its MSG91 template and DLT template id in Message templates; until then only WhatsApp and email go."],
    ["supportRefundMaxPaise", "Support refund limit per order (₹)", "Staff with the Support role can refund at most this much on one order (all refunds together). 0 = no limit. Managers and admins have no limit."],
    ["chatOpenHour", "Chat: staff answer from (hour, IST)", "0–23. Between this hour and the closing hour, visitors see “We're online”. Outside them they're asked for their mobile number so you can reply later."],
    ["chatCloseHour", "Chat: staff answer until (hour, IST)", "1–24, e.g. 18 = 6 pm. The same hours apply every day of the week."],
    ["chatRetentionDays", "Delete closed chats after (days)", "Closed chats are deleted this many days after the last message by the daily job (minimum 30). Chats are also removed when a customer deletes their account."],
    ["deletionGraceDays", "Account deletion waiting period (days)", "When a customer deletes their account, it is anonymised this many days later by the daily job, so they can change their mind by logging in. 0 = at the next daily run."],
    ["privacyResponseDays", "Answer privacy requests within (days)", "Sets the due date on Customers → Privacy requests. Confirm the legal timeline with your lawyer."],
    ["giftCardValidityMonths", "Gift card validity (months)", "How long a gift card can be redeemed after it is delivered. Kept at 12 or more (values below 12 are treated as 12). Money already in a wallet never expires."],
  ];
  return (
    <div className="grid max-w-6xl gap-5">
      <h1 className="page-title">Store settings</h1>
      <form action={saveSettings} className="card grid gap-x-10 gap-y-4 p-6 xl:grid-cols-2">
        {rows.map(([k, l, hint]) => (
          <div key={k} className="grid gap-1 sm:grid-cols-[1fr_160px] sm:items-center">
            <div><label htmlFor={k} className="font-semibold">{l}</label><p className="text-xs text-ink-soft">{hint}</p></div>
            <input id={k} name={k} type="number" step="0.01" min={0} defaultValue={k.endsWith("Paise") ? s[k] / 100 : s[k]} className="input tnum" />
          </div>
        ))}
        <button className="btn-primary justify-self-start xl:col-span-2">Save settings</button>
      </form>
      <p className="text-sm text-ink-soft">Payment gateway, SMS, WhatsApp and courier keys are set in the server’s environment file, not here, so they never reach the browser.</p>
    </div>
  );
}
