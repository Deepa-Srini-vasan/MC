import { db } from "@/lib/core/db";

/**
 * What a new store starts with; anything saved in Admin → Settings wins. The lines marked "client" are the client's
 * answers in docs/client/client-questionnaire-2026-12-13.md.
 */
export const DEFAULT_SETTINGS = {
  freeShippingAbovePaise: 100000, // client: free shipping from ₹1,000 (6.1)
  // Smallest retail order (item value before discounts) that can be placed online; 0 = no minimum
  minOrderPaise: 29900, // client: ₹299 minimum (6.7)
  // Guest checkout (prepaid only, no account needed): 1 = offered at checkout, 0 = customers must log in with OTP
  guestCheckoutOn: 0, // client: no guest checkout (6.6)
  shippingFeePaise: 6000,
  codFeePaise: 4900,
  codMaxOrderPaise: 0, // client: no cash on delivery (7.4–7.6); 0 = never offered
  shippingGstPct: 18,
  // Delivery fee by weight: the usual (or location) fee covers the first slab of this many grams; each further
  // slab or part adds shippingPerSlabPaise. 0 = flat fee whatever the weight (src/lib/shipping/shippingRuleMatch.ts weightedFee).
  shippingSlabGrams: 500,
  shippingPerSlabPaise: 0,
  // B2B
  b2bMinOrderPaise: 500000,
  b2bDueReminderDays: 7, // remind businesses about overdue credit orders every N days (0 = off); src/lib/b2b/b2bDues.ts
  b2bFreightPaise: 25000,
  // Bulk slab discounts on business orders, by cases of one pack (src/lib/b2b/b2bSlabs.ts). 0% = that slab is off.
  marketplaceStockBuffer: 5, // units per pack held back from Amazon/Flipkart files, so the website doesn't oversell; src/lib/catalog/marketplaceExport.ts
  marketplaceMarkupPct: 0, // % added to website prices on marketplaces (capped at MRP)
  marketplaceHandlingDays: 2, // days to dispatch, sent to Amazon
  b2bAdvancePct: 0, // part-advance option for business orders: % paid before confirming (0 = option off); src/lib/b2b/b2bAdvance.ts
  b2bAdvanceBalanceDays: 15, // balance due this many days after the advance is received
  b2bSlab1Cases: 10,
  b2bSlab1Pct: 0,
  b2bSlab2Cases: 25,
  b2bSlab2Pct: 0,
  b2bSlab3Cases: 50,
  b2bSlab3Pct: 0,
  b2bFreeFreightAbovePaise: 1500000,
  ewayBillAbovePaise: 5000000,
  // Default discount off retail price when a variant has no tier price set (percent)
  tierDiscountDistributor: 30,
  tierDiscountRetailer: 18,
  tierDiscountCorporate: 10,
  tierDiscountInstitution: 15,
  // Loyalty, referrals and subscriptions
  loyaltyEarnPct: 5,
  loyaltyMaxRedeemPct: 20,
  loyaltyMinRedeemPoints: 50,
  pointsExpiryDays: 365,
  referralFriendDiscountPaise: 10000,
  referralMinOrderPaise: 49900,
  referrerRewardPoints: 100,
  subscriptionDiscountPct: 10,
  // Reviews and cart recovery
  reviewPhotoPoints: 10,
  cartReminder1Hours: 1,
  cartReminder2Hours: 24,
  birthdayPoints: 50,
  // COD risk check and partial COD (see src/lib/orders/codRisk.ts)
  partialCodMode: 1, // 0 = off, 1 = advance only on risky COD orders, 2 = advance on every COD order
  partialCodAdvancePaise: 9900, // fixed advance paid online
  partialCodAdvancePct: 0, // 0 = use the fixed advance; else the larger of the fixed amount and this % of the order
  codRiskBlockScore: 80, // at or above this score COD is not offered
  codRiskAdvanceScore: 40, // at or above this score an advance is asked for (mode 1)
  prepaidDiscountPaise: 0, // off orders paid fully online at checkout
  // Unconfirmed COD orders (src/lib/orders/codConfirm.ts): hours until one WhatsApp reminder, and until the order is
  // cancelled automatically so its stock is freed (0 = off). Customers confirm by replying YES on WhatsApp.
  codReminderHours: 24,
  codAutoCancelHours: 48,
  // Gifting at checkout: wrap fee (0 = free) and whether wrapping is offered at all (1 = on, 0 = off)
  giftWrapPaise: 4900,
  giftWrapEnabled: 1,
  // Loyalty tiers: 12-month delivered spend needed (₹ in paise) and points earn multiplier (% of normal)
  tierSilverPaise: 200000,
  tierGoldPaise: 600000,
  tierPlatinumPaise: 1500000,
  tierSilverEarnPct: 125,
  tierGoldEarnPct: 150,
  tierPlatinumEarnPct: 200,
  // Free shipping for Gold above this cart value; Platinum always ships free (0 = use the normal rule)
  tierGoldFreeShipPaise: 99900,
  // Automatic WhatsApp follow-ups after delivery (see src/lib/orders/followups.ts); 0 = off
  // Minimum shelf life at dispatch (src/lib/catalog/shelfLifeRules.ts): orders can't ship with a batch that has fewer days
  // left than this; stock is allocated from batches that meet it first. 0 = no minimum. Client asked for 6 months
  // (questionnaire 9.10) but products say "best before 6 months from manufacture": confirm before setting 180.
  minShelfLifeDays: 0,
  reviewRequestDays: 5, // client: 5 days after delivery (10.1)
  reorderReminderDays: 30,
  productionSalesDays: 30,
  productionLeadDays: 3,
  productionCoverDays: 30,
  // Gift cards: months a card can be redeemed after it is delivered (kept at 12 or more; see src/lib/payments/giftCards.ts)
  giftCardValidityMonths: 12,
  // Honest social proof on product cards and pages ("N bought in the last 30 days", "Only N left"): 1 = on, 0 = off
  socialProofOn: 1,
  // Customer self-service before packing (see src/lib/orders/orderSelfService.ts): 1 = on, 0 = off
  customerCancelOn: 1,
  customerAddressChangeOn: 1,
  // "Frequently bought together" on product pages and suggestions in the cart and checkout (src/lib/catalog/recommendations.ts): 1 = on, 0 = off
  recommendationsOn: 1,
  // Local delivery by our own riders (Admin → Local delivery, src/lib/shipping/localDelivery.ts): 1 = on, 0 = off
  localDeliveryOn: 0,
  // Delivery charge for local orders (the free-shipping threshold applies the same way as for courier orders)
  localDeliveryFeePaise: 0,
  // How many days of slots checkout offers (today counts as the first day)
  localSlotDays: 3,
  // Failed doorstep attempts before staff should return the order to stock (RTO) or cancel it
  localMaxAttempts: 2,
  // Order tags and priority (src/lib/orders/orderTags.ts): automatic tags at order creation (1 = on, 0 = off),
  // the "High value" tag threshold, and whether VIP customers' orders start at HIGH priority
  orderAutoTagsOn: 1,
  highValueOrderPaise: 300000,
  codOtpAbovePaise: 0, // COD orders at or above this need a code sent to the delivery number (0 = off); src/lib/orders/codOtp.ts
  vipPriorityOn: 1,
  // Duplicate order check (src/lib/orders/duplicateOrders.ts): look back this many minutes for a near-identical order; 0 = off
  duplicateWindowMinutes: 120,
  // Privacy rights (src/lib/core/privacy.ts): days a deleted account waits before it is anonymised (the customer can
  // cancel by logging in), and days staff have to answer a privacy request (TODO(lawyer): confirm under the DPDP Rules)
  // Welcome series for new accounts (src/lib/marketing/welcome.ts): 1 = on, 0 = off; minutes after sign-up for the welcome
  // WhatsApp + email; days after sign-up for the follow-up email to people who haven't ordered (0 = no follow-up)
  // Failed-payment recovery (src/lib/payments/paymentRecovery.ts): minutes after an unpaid online order to send a "finish paying"
  // WhatsApp (0 = off; must be under the 30-minute hold), and whether to message when the unpaid order expires (1 = on)
  payReminderMinutes: 10,
  payLapsedMessageOn: 1,
  welcomeMessagesOn: 1,
  welcomeDelayMinutes: 30,
  welcomeFollowupDays: 3,
  // Store chat widget (src/lib/messaging/chat.ts): 1 = on, 0 = off; hours (IST, 0–24) when staff answer chats, shown to
  // visitors as "online"; days a closed chat is kept before it is deleted
  // Courier choice when booking (src/lib/shipping/courierChoice.ts): 0 = courier's recommendation, 1 = cheapest, 2 = fastest,
  // 3 = best value; and leave out couriers whose RTO % on our last 90 days of parcels is above this (0 = off)
  courierRule: 0,
  courierMaxRtoPct: 0,
  // Google Shopping / Meta catalogue feed at /feeds/google.xml (src/lib/catalog/productFeed.ts): 1 = on, 0 = off (404)
  googleFeedOn: 1,
  // EMI / Pay Later display (src/lib/payments/emi.ts): estimates on the product page and checkout. Turn on only once
  // EMI / Pay Later are enabled on your Razorpay account, which offers the real plans when the customer pays.
  emiOn: 0,
  emiMinPaise: 300000,
  emiRatePct: 16,
  payLaterOn: 0,
  paymentGateway: 0,
  paymentGatewayChoice: 0,
  // One-tap checkout (src/lib/auth/oneTapRules.ts): 1 = "Buy now" for signed-in customers with a saved address, 0 = off.
  oneTapOn: 1,
  productApprovalOn: 0,
  pushOn: 1,
  pushOrderUpdates: 1,
  chatOn: 1,
  chatOpenHour: 10,
  chatCloseHour: 19, // client: chat 10 am–7 pm (questionnaire 8.8)
  whatsappBot: 1, // WhatsApp menu bot on (questionnaire 8.6/8.7); src/lib/messaging/waBot.ts
  supportRefundMaxPaise: 0, // Support role refund limit per order (0 = none); src/lib/orders/refundLimits.ts
  orderSms: 1, // order SMS (confirmed, shipped, delivered, cancelled) when their MSG91 templates are set up
  chatRetentionDays: 180,
  deletionGraceDays: 7,
  privacyResponseDays: 30,
} as const;

export type StoreSettings = { -readonly [K in keyof typeof DEFAULT_SETTINGS]: number };

/**
 * Inside a transaction, pass its client: reading through `db` there needs a second connection, and when many checkouts run
 * at once they all hold one connection while waiting for another, which freezes the site.
 */
export async function getSettings(client: Pick<typeof db, "setting"> = db): Promise<StoreSettings> {
  const rows = await client.setting.findMany();
  const out = { ...DEFAULT_SETTINGS } as StoreSettings;
  for (const r of rows) {
    if (r.key in out) (out as Record<string, number>)[r.key] = Number(r.value);
  }
  return out;
}
