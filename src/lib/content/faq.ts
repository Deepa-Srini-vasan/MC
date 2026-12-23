import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import type { StoreSettings } from "@/lib/core/settings";
import type { Locale } from "@/i18n/config";

/**
 * Store FAQ (/faq), edited in Admin → Store FAQ. Each question belongs to one of the fixed categories
 * below (names come from the storefront dictionaries: faq.cat.<key>). Answers are markdown-lite
 * (src/lib/core/markdown.ts). Tamil / Hindi text is optional per question; empty falls back to English.
 */
import { FAQ_CATEGORIES, isFaqCategory, type FaqCategory } from "@/lib/content/faqRules";

export * from "@/lib/content/faqRules";

export type FaqView = { id: string; category: FaqCategory; question: string; answer: string };

/** Published questions in the shopper's language, grouped in category order. */
export async function publishedFaqs(locale: Locale): Promise<{ category: FaqCategory; items: FaqView[] }[]> {
  const rows = await db.faqItem.findMany({ where: { published: true }, orderBy: [{ sort: "asc" }, { createdAt: "asc" }] });
  const pick = (en: string, tr: string | null | undefined) => (tr && tr.trim() ? tr : en);
  const views: FaqView[] = rows
    .filter((r) => isFaqCategory(r.category))
    .map((r) => ({
      id: r.id,
      category: r.category as FaqCategory,
      question: locale === "ta" ? pick(r.question, r.questionTa) : locale === "hi" ? pick(r.question, r.questionHi) : r.question,
      answer: locale === "ta" ? pick(r.answer, r.answerTa) : locale === "hi" ? pick(r.answer, r.answerHi) : r.answer,
    }));
  return FAQ_CATEGORIES.map((category) => ({ category, items: views.filter((v) => v.category === category) })).filter((g) => g.items.length);
}

/**
 * Starter questions for an empty FAQ (Admin → Store FAQ → "Add starter questions"). Numbers come from the
 * current settings; the rest describes how the store already works. They are added as drafts (not
 * published) so staff read and adjust them before customers see them.
 */
export function starterFaqs(s: StoreSettings): { category: FaqCategory; question: string; answer: string }[] {
  const freeShip = rupees(s.freeShippingAbovePaise);
  const fee = rupees(s.shippingFeePaise);
  const codFee = rupees(s.codFeePaise);
  const codMax = rupees(s.codMaxOrderPaise);
  return [
    { category: "ordering", question: "Do I need an account to order?", answer: "You sign in with your mobile number and a one-time code, so there's no password to remember. Your orders, addresses and Club points are then saved for next time." },
    { category: "ordering", question: "Can I change or cancel my order?", answer: `Yes, until we pack it. Open the order from **My account** and tap **Cancel order** or **Change address**. Once it's packed, message us with your order number and we'll help.` },
    { category: "delivery", question: "How much is delivery?", answer: `Delivery is free on orders of ${freeShip} or more. Below that, delivery costs ${fee}.` },
    { category: "delivery", question: "How do I track my order?", answer: "We send WhatsApp updates when your order is confirmed, shipped and delivered. You can also [track your order](/track) any time with your order number." },
    { category: "payments", question: "Which payment methods do you accept?", answer: s.codMaxOrderPaise > 0 ? `UPI, cards, net banking and wallets through our secure payment partner, plus cash on delivery for orders up to ${codMax}.` : "UPI, cards, net banking and wallets through our secure payment partner. Cash on delivery isn't available right now." },
    // Only while cash on delivery is offered at all.
    ...(s.codMaxOrderPaise > 0 ? [{ category: "payments" as FaqCategory, question: "Is there a charge for cash on delivery?", answer: s.codFeePaise > 0 ? `Yes, a cash-on-delivery fee of ${codFee} is added at checkout. Paying online avoids it.` : "No, cash on delivery is free." }] : []),
    { category: "payments", question: "My payment failed. Was I charged?", answer: "If a payment doesn't complete, the order isn't placed and nothing is charged. If money left your account anyway, message us with your order number and we'll sort it out." },
    { category: "returns", question: "What if my order arrives damaged or wrong?", answer: "Sorry about that! Raise a return from your order page within 48 hours of delivery, with a photo. We'll arrange a replacement or a refund." },
    { category: "returns", question: "How long do refunds take?", answer: "Refunds to your Nutri Foodzee wallet are instant. Refunds to UPI, card or bank take 5–7 working days after we approve them." },
    { category: "products", question: "Are your products good for kids?", answer: "Our noodles, pasta, muesli, health mixes and snacks are made from millets for everyday family meals. Each product page lists the full ingredients, allergens and nutrition, so you can check what suits your child." },
    { category: "products", question: "How should I store the packs?", answer: "Keep packs in a cool, dry place away from sunlight. Once opened, close the pack tightly or move it to an airtight container. The best-before date is printed on every pack." },
    { category: "account", question: "What are Club points?", answer: `You earn Club points on every order and can use them on your next one. See your balance in **My account**.` },
    { category: "account", question: "How do I download or delete my data?", answer: "Go to **My account → Privacy & my data**. You can download your data, change your message choices or delete your account." },
    { category: "business", question: "Do you sell in bulk to shops and companies?", answer: "Yes. [Apply for a business account](/business/register) to get trade prices, case packs and GST invoices." },
  ];
}
