/** Support tickets on top of store chats (QA-168): categories, priorities and reply-time targets. Pure. */
export const TICKET_CATEGORIES = {
  GENERAL: "General question",
  ORDER: "Order",
  DELIVERY: "Delivery",
  PAYMENT: "Payment / refund",
  PRODUCT: "Product",
  RETURN: "Return / damage",
  BUSINESS: "Business (B2B)",
} as const;
export const TICKET_PRIORITIES = { LOW: "Low", NORMAL: "Normal", HIGH: "High", URGENT: "Urgent" } as const;
export type TicketPriority = keyof typeof TICKET_PRIORITIES;

/** Hours to answer a waiting customer, by priority. */
export const REPLY_TARGET_HOURS: Record<TicketPriority, number> = { URGENT: 1, HIGH: 4, NORMAL: 24, LOW: 48 };

export const ticketRef = (n: number | null | undefined) => (n ? `T-${n}` : "T-?");
export const isCategory = (s: string): s is keyof typeof TICKET_CATEGORIES => s in TICKET_CATEGORIES;
export const isPriority = (s: string): s is TicketPriority => s in TICKET_PRIORITIES;

/** When the reply is due (null when nothing is owed). */
export function replyDueAt(t: { status: string; awaitingReply: boolean; lastMessageAt: Date; priority: string }): Date | null {
  if (t.status !== "OPEN" || !t.awaitingReply) return null;
  const h = REPLY_TARGET_HOURS[isPriority(t.priority) ? t.priority : "NORMAL"];
  return new Date(+t.lastMessageAt + h * 3_600_000);
}

export const isOverdue = (t: Parameters<typeof replyDueAt>[0], now = new Date()) => {
  const due = replyDueAt(t);
  return !!due && due < now;
};

/** Words in the first message that suggest a category (staff can change it). */
export function guessCategory(text: string): keyof typeof TICKET_CATEGORIES {
  const s = text.toLowerCase();
  if (/refund|payment|paid|upi|money|charged/.test(s)) return "PAYMENT";
  if (/damage|broken|leak|return|replace|expired/.test(s)) return "RETURN";
  if (/deliver|courier|track|shipping|parcel|not received|late/.test(s)) return "DELIVERY";
  if (/bulk|wholesale|distributor|gst|business|dealer/.test(s)) return "BUSINESS";
  if (/order|nfz-\d+|cancel/.test(s)) return "ORDER";
  if (/ingredient|taste|cook|recipe|stock|price|pack/.test(s)) return "PRODUCT";
  return "GENERAL";
}

/** An order number mentioned in a message ("NFZ-100021"), if any. */
export const orderNumberIn = (text: string) => /\bNFZ-\d{4,8}\b/i.exec(text)?.[0].toUpperCase() ?? null;
