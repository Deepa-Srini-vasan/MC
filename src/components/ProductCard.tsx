import { ProductCardView } from "./ProductCardView";
import { toCard, type CardProduct } from "@/lib/catalog/catalog";
import { activeOffers, badgeFor } from "@/lib/marketing/offers";
import { withProof } from "@/lib/catalog/socialProof";

export async function ProductCard({ p }: { p: CardProduct }) {
  const c = toCard(p);
  if (!c) return null;
  // Live offers are loaded once per request (cached), so this is cheap per card.
  const offer = badgeFor(await activeOffers(), { productId: p.id, categoryId: p.categoryId, variantIds: p.variants.map((v) => v.id) });
  const [card] = await withProof([{ ...c, offer }]);
  return <ProductCardView c={card} />;
}
