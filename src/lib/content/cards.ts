/** Public product card data: safe to send to the browser (no costs, no batch details). */
export type PublicCard = {
  id: string;
  slug: string;
  name: string;
  imageColor: string;
  imageUrl: string | null;
  milletType: string | null;
  isCombo: boolean;
  variant: { id: string; label: string; pricePaise: number; mrpPaise: number; netGrams: number };
  /** One-line description shown on the card. */
  shortDesc?: string;
  /** Every live pack size, for the size chips on the card (variant above is the one picked by default). */
  sizes?: { id: string; label: string; pricePaise: number; mrpPaise: number; netGrams: number; inStock: boolean }[];
  inStock: boolean;
  rating: { avg: number; count: number } | null;
  /** Live automatic offer on this product, e.g. { text: "Buy 2 Get 1", label: "Buy 2 Get 1 Free on noodles" }. */
  offer?: { text: string; label: string; /** ISO end time when the offer is a flash sale with a countdown. */ endsAt?: string } | null;
  /** Honest social proof (see src/lib/catalog/socialProof.ts): paid orders in 30 days (≥ 10) and real stock left (1–5). */
  proof?: { bought30?: number; left?: number } | null;
};
