/** Store FAQ topics and limits (no database access, so client components can use them). See ./faq.ts. */
export const FAQ_CATEGORIES = ["ordering", "delivery", "payments", "returns", "products", "account", "business"] as const;
export type FaqCategory = (typeof FAQ_CATEGORIES)[number];
export const isFaqCategory = (c: string): c is FaqCategory => (FAQ_CATEGORIES as readonly string[]).includes(c);

/** Admin labels (English). */
export const FAQ_CATEGORY_LABEL: Record<FaqCategory, string> = {
  ordering: "Ordering",
  delivery: "Delivery",
  payments: "Payments & COD",
  returns: "Cancellations, returns & refunds",
  products: "Our products",
  account: "Account, points & privacy",
  business: "Business & bulk orders",
};

export const FAQ_LIMITS = { question: 200, answer: 4000 } as const;
